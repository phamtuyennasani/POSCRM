import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, notFound, ruleViolation } from "@/lib/errors";
import type { PrintAgent } from "@/generated/prisma/client";
import { limit, limitKey } from "@/modules/access/zone";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { requireBranchAdmin } from "@/modules/auth/branch-access";
import { publish } from "@/modules/realtime/bus";
import { currentRelease, newer, platformSchema, type AgentPlatform } from "./agent-release";
import { agentAlive, printerState } from "./reach";

// Trạm in (8B.1, 8B.2, 8B.7): ghép bằng mã một lần, mỗi trạm một khóa riêng, chỉ thấy phiếu của chi
// nhánh mình. Máy chủ chỉ lưu bản băm của mã và khóa.

const CODE_MINUTES = 10;
// Bỏ các chữ, số dễ đọc nhầm: 0 O 1 I L
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

const hash = (kind: string, text: string) =>
  createHash("sha256").update(`${kind}:${text}`).digest("hex");
const plainCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const agentName = z.string().trim().min(1, "Chưa nhập tên trạm").max(100);

function newCode() {
  const c = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  return {
    code: `${c.slice(0, 4)}-${c.slice(4)}`,
    codeHash: hash("ma-ghep", c),
    codeExpiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
  };
}

function changed(branchId: string, id: string) {
  publish({ type: "agent.changed", branchId, data: { id } });
}

/** Làm việc với trạm của chi nhánh khác mà không phải đổi nơi làm việc: chỉ chủ quán của chi nhánh đó. */
export async function actorAt(actor: AuditActor, branchId: string): Promise<AuditActor> {
  if (branchId !== actor.branchId) await requireBranchAdmin(prisma, actor.userId, [branchId]);
  return { ...actor, branchId };
}

/** Trạm, kèm người thao tác tính ở chi nhánh của trạm để nhật ký ghi đúng nơi. */
async function own(actor: AuditActor, id: string) {
  const a = await prisma.printAgent.findFirst({ where: { id, deletedAt: null } });
  if (!a) throw notFound("Không tìm thấy trạm in");
  return { a, by: await actorAt(actor, a.branchId) };
}

export async function createAgent(actor: AuditActor, name: string) {
  const { code, ...secret } = newCode();
  const a = await prisma.printAgent.create({
    data: { branchId: actor.branchId, name, ...secret },
  });
  await writeAudit(prisma, actor, {
    action: "agent.create",
    entityType: "print_agent",
    entityId: a.id,
    entityLabel: a.name,
  });
  changed(actor.branchId, a.id);
  return { id: a.id, code, expiresAt: secret.codeExpiresAt.toISOString() };
}

/** Mã mới cho trạm đã có: thay máy tính mà giữ nguyên các máy in đã khai báo. */
export async function renewAgentCode(actor: AuditActor, id: string) {
  const { a, by } = await own(actor, id);
  const { code, ...secret } = newCode();
  await prisma.printAgent.update({ where: { id }, data: secret });
  await writeAudit(prisma, by, {
    action: "agent.code",
    entityType: "print_agent",
    entityId: id,
    entityLabel: a.name,
  });
  changed(a.branchId, id);
  return { id, code, expiresAt: secret.codeExpiresAt.toISOString() };
}

export async function renameAgent(actor: AuditActor, id: string, name: string) {
  const { a, by } = await own(actor, id);
  await prisma.printAgent.update({ where: { id }, data: { name } });
  await writeAudit(prisma, by, {
    action: "agent.rename",
    entityType: "print_agent",
    entityId: id,
    entityLabel: name,
    before: { ten: a.name },
    after: { ten: name },
  });
  changed(a.branchId, id);
}

/** Gỡ trạm: khóa mất hiệu lực ngay, phiếu trạm đang giữ quay lại hàng chờ. */
export async function removeAgent(actor: AuditActor, id: string) {
  const { a, by } = await own(actor, id);
  await prisma.printAgent.update({
    where: { id },
    data: { deletedAt: new Date(), keyHash: null, codeHash: null, online: false },
  });
  await prisma.outboxJob.updateMany({
    where: { status: "SENT", lockedBy: `agent:${id}` },
    data: { status: "WAITING", lockedAt: null, lockedBy: null, maybePrintedBy: id },
  });
  await writeAudit(prisma, by, {
    action: "agent.remove",
    entityType: "print_agent",
    entityId: id,
    entityLabel: a.name,
    sensitive: true,
  });
  changed(a.branchId, id);
  await publishPrinters(id);
}

export async function requestScan(actor: AuditActor, id: string) {
  const { a } = await own(actor, id);
  if (!agentAlive(a)) throw ruleViolation("Trạm in đang mất kết nối nên chưa tìm được máy in");
  await prisma.printAgent.update({ where: { id }, data: { scanRequestedAt: new Date() } });
  changed(a.branchId, id);
}

/** Báo lại trạng thái mọi máy in của trạm cho các trang đang mở. */
async function publishPrinters(agentId: string) {
  const printers = await prisma.printer.findMany({
    where: { agentId, deletedAt: null },
    include: { agent: true },
  });
  for (const p of printers)
    publish({
      type: "printer.status",
      branchId: p.branchId,
      data: { id: p.id, ...printerState(p) },
    });
}

/** Đổi trạng thái nối, chỉ báo một lần cho mỗi lần đổi. */
export async function setOnline(a: Pick<PrintAgent, "id" | "branchId">, online: boolean) {
  const r = await prisma.printAgent.updateMany({
    where: { id: a.id, online: !online },
    data: { online },
  });
  if (!r.count) return;
  changed(a.branchId, a.id);
  await publishPrinters(a.id);
}

// ── Phía trạm in gọi tới ──

const deviceSchema = z.object({
  kind: z.enum(["lan", "windows"]), // windows: đã cài trong Windows hoặc trong máy Mac
  name: z.string().max(255),
  host: z.string().max(100).default(""),
  port: z.number().int().min(0).max(65535).default(0),
  detail: z.string().max(255).default(""),
});
export const devicesSchema = z.object({ devices: z.array(deviceSchema).max(300) });
export type AgentPrinter = z.infer<typeof deviceSchema>;

export const pairSchema = z.object({
  code: z.string().max(40),
  computer: z.string().trim().max(100).default(""),
  version: z.string().trim().max(40).default(""),
  platform: platformSchema,
});

export async function pairAgent(input: z.infer<typeof pairSchema>, ip: string | null) {
  if (!limit("ghep:" + limitKey(ip), 10, 600_000))
    throw ruleViolation("Nhập sai mã quá nhiều lần. Chờ 10 phút rồi thử lại.");
  const codeHash = hash("ma-ghep", plainCode(input.code));
  const key = randomBytes(32).toString("base64url");
  const found = await prisma.printAgent.findFirst({
    where: {
      codeHash,
      codeExpiresAt: { gt: new Date() },
      deletedAt: null,
      branch: { active: true, deletedAt: null },
    },
    include: { branch: true },
  });
  // Hai máy cùng nhập một mã: chỉ máy đầu tiên xóa được mã nên chỉ một máy ghép được.
  const taken = found
    ? await prisma.printAgent.updateMany({
        where: { id: found.id, codeHash },
        data: {
          codeHash: null,
          codeExpiresAt: null,
          keyHash: hash("khoa-tram", key),
          pairedAt: new Date(),
          computer: input.computer || null,
          version: input.version || null,
          platform: input.platform,
          scanRequestedAt: new Date(),
          scannedAt: null,
        },
      })
    : { count: 0 };
  if (!found || !taken.count)
    throw notFound("Mã ghép không đúng hoặc đã hết hạn. Lấy mã mới ở trang Quản lý.");
  await writeAudit(
    prisma,
    {
      userId: null,
      userName: "Trạm in",
      branchId: found.branchId,
      deviceName: input.computer || null,
      ip,
    },
    {
      action: "agent.pair",
      entityType: "print_agent",
      entityId: found.id,
      entityLabel: found.name,
      after: { may_tinh: input.computer, phien_ban: input.version },
      sensitive: true,
    },
  );
  changed(found.branchId, found.id);
  return { key, agent: found.name, branch: found.branch.name };
}

export async function authAgent(req: Request) {
  const key = /^TramIn ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const a = key
    ? await prisma.printAgent.findUnique({
        where: { keyHash: hash("khoa-tram", key) },
        include: { branch: true },
      })
    : null;
  if (!a || a.deletedAt || !a.branch.active || a.branch.deletedAt)
    throw new AppError("AGENT_REVOKED", "Trạm in này đã bị gỡ hoặc ghép lại ở máy khác.");
  return a;
}
export type AuthedAgent = Awaited<ReturnType<typeof authAgent>>;

export async function agentSeen(
  a: AuthedAgent,
  { version, platform }: { version: string; platform: AgentPlatform },
) {
  await prisma.printAgent.update({
    where: { id: a.id },
    data: {
      lastSeenAt: new Date(),
      platform,
      ...(version && version !== a.version ? { version } : {}),
    },
  });
  await setOnline(a, true);
}

export async function saveDevices(a: AuthedAgent, devices: AgentPrinter[]) {
  await prisma.printAgent.update({
    where: { id: a.id },
    data: { devices: devices as never, scannedAt: new Date() },
  });
  changed(a.branchId, a.id);
}

export function wantsScan(a: Pick<PrintAgent, "scanRequestedAt" | "scannedAt">) {
  return !!a.scanRequestedAt && (!a.scannedAt || a.scannedAt < a.scanRequestedAt);
}

// ── Trang Quản lý ──

export interface AgentBranch {
  id: string;
  name: string;
}

/** `branches`: các chi nhánh người xem quản lý. Trạm của nơi khác để riêng vì máy in chỉ khai báo được tại chỗ. */
export async function listAgents(branchId: string, branches: AgentBranch[]) {
  const [rows, windows, mac] = await Promise.all([
    prisma.printAgent.findMany({
      where: { branchId: { in: [branchId, ...branches.map((b) => b.id)] }, deletedAt: null },
      include: {
        printers: { where: { deletedAt: null }, select: { id: true } },
        branch: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    currentRelease("windows"),
    currentRelease("mac"),
  ]);
  const now = Date.now();
  const releases = { windows, mac };
  const outdated = (a: PrintAgent) => {
    const release = releases[platformSchema.parse(a.platform)];
    return !!release && !!a.version && newer(release.version, a.version);
  };
  const agents = rows.map((a) => ({
    id: a.id,
    name: a.name,
    branch: a.branch,
    paired: !!a.keyHash,
    online: agentAlive(a, now),
    codeExpiresAt:
      a.codeHash && a.codeExpiresAt && a.codeExpiresAt.getTime() > now
        ? a.codeExpiresAt.toISOString()
        : null,
    computer: a.computer,
    version: a.version,
    outdated: outdated(a),
    lastSeenAt: a.lastSeenAt?.toISOString() ?? null,
    scanning: agentAlive(a, now) && wantsScan(a),
    scannedAt: a.scannedAt?.toISOString() ?? null,
    devices: (a.devices as AgentPrinter[] | null) ?? [],
    printerCount: a.printers.length,
  }));
  return {
    branchId,
    branches,
    /** Dung lượng bộ cài đang có cho từng loại máy, null là chưa đóng gói. */
    installers: { windows: windows?.size ?? null, mac: mac?.size ?? null },
    agents: agents.filter((a) => a.branch.id === branchId),
    others: agents.filter((a) => a.branch.id !== branchId),
  };
}
export type AgentList = Awaited<ReturnType<typeof listAgents>>;
