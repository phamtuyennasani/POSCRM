import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma, transaction } from "@/lib/db";
import { AppError, conflict, forbidden, notFound } from "@/lib/errors";
import { limit, limitKey, remotePassword } from "@/modules/access/zone";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import { homeBranch } from "./login";
import { ADMIN_CODES, canLeadShift, isAdmin } from "./permissions";
import type { SessionUser } from "./session";

// Duyệt máy khi phần mềm chạy trên tên miền (8A.3, quyết định 118). Ai biết địa chỉ cũng mở được trang
// đăng nhập, mà PIN chỉ có 4 số, nên máy lạ phải được quản lý duyệt một lần trước khi máy chủ nhận PIN.
// Mỗi máy giữ một khóa ngẫu nhiên (trình duyệt: cookie; ứng dụng: kho khóa của điện thoại), máy chủ chỉ
// lưu SHA-256. Chạy trong mạng quán thì không dùng tới.

export const DEVICE_KEY_COOKIE = "poscrm_may";
const DAY = 86_400_000;

export function newDeviceKey() {
  return randomBytes(32).toString("base64url");
}
export function isDeviceKey(key: string | null | undefined): key is string {
  return !!key && /^[A-Za-z0-9_-]{43}$/.test(key);
}
function hashKey(key: string) {
  return createHash("sha256")
    .update("may:" + key)
    .digest("hex");
}
/** Mã 6 số hiện trên máy chờ duyệt và trong danh sách của quản lý để hai bên đối chiếu. */
function codeOf(keyHash: string) {
  return String(parseInt(keyHash.slice(0, 12), 16) % 1_000_000).padStart(6, "0");
}
export function deviceCode(key: string) {
  return codeOf(hashKey(key));
}

export async function approvedDevice(key: string | null | undefined) {
  if (!isDeviceKey(key)) return null;
  const row = await prisma.loginDevice.findUnique({ where: { keyHash: hashKey(key) } });
  return row?.state === "APPROVED" ? row : null;
}

export interface DeviceAttempt {
  key: string;
  kind: "web" | "app";
  /** Tên máy do người dùng đặt; không có thì suy từ trình duyệt. */
  name: string | null;
  userAgent: string | null;
  ip: string | null;
  userId?: string;
  username?: string;
  secret: string;
}

function describe(input: DeviceAttempt) {
  if (input.kind === "app") return "Ứng dụng Phục vụ";
  if (input.name) return input.name;
  const ua = input.userAgent ?? "";
  const on = /iPad/.test(ua)
    ? "iPad"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Macintosh/.test(ua)
            ? "Mac"
            : "Máy khác";
  const by = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\/|CriOS/.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "";
  return by ? `${on} · ${by}` : on;
}

// Cùng một câu trả lời cho tên đúng, tên sai, PIN đúng, PIN sai: máy lạ không dò được gì.
function pending(key: string) {
  return new AppError(
    "DEVICE_PENDING",
    "Máy này chưa được duyệt. Đọc mã trên màn hình cho quản lý để duyệt một lần.",
    { deviceCode: deviceCode(key) },
  );
}

/**
 * Gọi trước khi kiểm tra PIN. Máy đã duyệt thì đi tiếp. Máy chưa duyệt chỉ đi tiếp khi chủ quán gõ mật
 * khẩu mạnh, vì phải có người vào được để duyệt máy đầu tiên; các trường hợp khác ghi yêu cầu rồi dừng.
 */
export async function admitDevice(input: DeviceAttempt) {
  const approved = await approvedDevice(input.key);
  if (approved) return { deviceId: approved.id, approved: true };
  const user = await prisma.user.findFirst({
    where: {
      active: true,
      deletedAt: null,
      ...(input.userId
        ? { id: input.userId }
        : { username: input.username?.trim().toLowerCase() ?? "" }),
      branchRoles: {
        some: { branch: { active: true, deletedAt: null }, role: { deletedAt: null } },
      },
    },
    include: { branchRoles: { include: { role: true } } },
  });
  // Mỗi địa chỉ chỉ gửi được 10 yêu cầu trong 10 phút, đủ cho quán mà không làm ngập danh sách chờ.
  if (!user || !limit("device:" + limitKey(input.ip), 10, 600_000)) throw pending(input.key);
  const branch = await homeBranch({ userId: user.id });
  const seen = {
    kind: input.kind,
    name: describe(input).slice(0, 100),
    branchId: branch.id,
    userId: user.id,
    state: "PENDING",
    requestedAt: new Date(),
  };
  const keyHash = hashKey(input.key);
  await prisma.loginDevice.deleteMany({
    where: { state: "PENDING", requestedAt: { lt: new Date(Date.now() - 7 * DAY) } },
  });
  const row = await prisma.loginDevice.upsert({
    where: { keyHash },
    create: { keyHash, ...seen },
    update: seen,
  });
  const owner =
    user.loginMethod === "PASSWORD" &&
    remotePassword(input.secret) &&
    user.branchRoles.some((r) => ADMIN_CODES.includes(r.role.code ?? "")) &&
    limit("owner:" + limitKey(input.ip), 4, 15 * 60_000);
  if (owner) return { deviceId: row.id, approved: false };
  publish({
    type: "device.request",
    branchId: branch.id,
    data: { code: codeOf(keyHash), userName: user.displayName, name: seen.name },
  });
  throw pending(input.key);
}

/** Sai mật khẩu từ máy chưa duyệt cũng trả lời như máy lạ, để không lộ tên nào là chủ quán. */
export function hideFromStranger(e: unknown, key: string) {
  if (e instanceof AppError && ["UNAUTHORIZED", "LOCKED", "FORBIDDEN"].includes(e.code))
    return pending(key);
  return e;
}

/** Ghi máy đang được ai dùng; danh sách tên trên ứng dụng đi theo chi nhánh của người này. */
export async function deviceUsed(
  id: string,
  user: { userId: string; branchId: string; roleCode: string | null },
) {
  await prisma.loginDevice.update({
    where: { id },
    data: {
      lastLoginAt: new Date(),
      ...(isAdmin(user.roleCode) ? {} : { userId: user.userId, branchId: user.branchId }),
    },
  });
}

/** Quản lý xem và duyệt máy của chi nhánh mình; chủ quán xem mọi chi nhánh mình quản trị. */
async function reach(user: SessionUser) {
  if (!canLeadShift(user.roleCode) || user.dutyManager) throw forbidden();
  if (!isAdmin(user.roleCode)) return [user.branchId];
  const rows = await prisma.userBranchRole.findMany({
    where: {
      userId: user.userId,
      branch: { active: true, deletedAt: null },
      role: { deletedAt: null, code: { in: ADMIN_CODES } },
    },
    select: { branchId: true },
  });
  return rows.map((r) => r.branchId);
}

export async function listDevices(user: SessionUser, key?: string | null) {
  const branchIds = await reach(user);
  const rows = await prisma.loginDevice.findMany({
    where: {
      branchId: { in: branchIds },
      OR: [
        { state: "APPROVED" },
        { state: "PENDING", requestedAt: { gte: new Date(Date.now() - DAY) } },
      ],
    },
    include: {
      user: { select: { displayName: true } },
      branch: { select: { name: true } },
      sessions: { orderBy: { lastSeenAt: "desc" }, take: 1, select: { lastSeenAt: true } },
    },
    orderBy: { requestedAt: "desc" },
    take: 300,
  });
  const mine = isDeviceKey(key) ? hashKey(key) : null;
  return {
    devices: rows.map((d) => ({
      id: d.id,
      code: codeOf(d.keyHash),
      name: d.name,
      kind: d.kind as "web" | "app",
      waiting: d.state === "PENDING",
      userName: d.user.displayName,
      branchName: branchIds.length > 1 ? d.branch.name : null,
      requestedAt: d.requestedAt.toISOString(),
      decidedBy: d.decidedBy,
      lastSeenAt: d.sessions[0]?.lastSeenAt.toISOString() ?? null,
      current: d.keyHash === mine,
    })),
  };
}
export type DeviceList = Awaited<ReturnType<typeof listDevices>>;

export async function decideLoginDevice(
  user: SessionUser,
  actor: AuditActor,
  id: string,
  approve: boolean,
) {
  const branchIds = await reach(user);
  const revoked = await transaction(async (tx) => {
    const row = await tx.loginDevice.findFirst({
      where: { id, branchId: { in: branchIds } },
      include: { user: { select: { displayName: true } } },
    });
    if (!row) throw notFound("Không tìm thấy máy này");
    const state = approve ? "APPROVED" : "REVOKED";
    const changed = await tx.loginDevice.updateMany({
      where: { id, state: approve ? "PENDING" : { in: ["PENDING", "APPROVED"] } },
      data: { state, decidedAt: new Date(), decidedBy: user.displayName },
    });
    if (!changed.count) throw conflict("Yêu cầu đã thay đổi. Hãy tải lại danh sách.");
    const open = approve
      ? []
      : await tx.session.findMany({
          where: { deviceId: id, revokedAt: null },
          select: { id: true, branchId: true },
        });
    if (open.length)
      await tx.session.updateMany({
        where: { id: { in: open.map((s) => s.id) } },
        data: { revokedAt: new Date() },
      });
    await writeAudit(
      tx,
      { ...actor, branchId: row.branchId },
      {
        action: approve ? "auth.device_approve" : "auth.device_revoke",
        entityType: "device",
        entityId: id,
        entityLabel: `${row.name} · ${row.user.displayName}`,
        before: { trang_thai: row.state },
        after: { trang_thai: state, ma_may: codeOf(row.keyHash) },
        sensitive: true,
      },
    );
    return { branchId: row.branchId, open };
  });
  for (const s of revoked.open)
    publish({ type: "session.revoked", branchId: s.branchId, data: s.id });
  publish({ type: "device.changed", branchId: revoked.branchId });
  return { ok: true };
}
