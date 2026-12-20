import { requireBranchAdmin } from "@/modules/auth/branch-access";
import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { badRequest, forbidden, ruleViolation } from "@/lib/errors";
import { newId } from "@/lib/id";
import { mulRatio } from "@/lib/money";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import { branchReport, branchStaff } from "./branch-report";
import { moveStaff } from "./branch-staff";
import { range } from "@/modules/inventory/reports";
import { ADMIN_CODES, isAdmin, DEFAULT_ROLES, type Scope } from "@/modules/auth/permissions";
import {
  lockBooks,
  material,
  checkPeriod,
  currentDay,
  header,
  move,
  balance,
  distinct,
} from "@/modules/inventory/ledger";
import { flushSales } from "@/modules/inventory/sales";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { listChannels } from "@/modules/price-lists/channels";
import { lockCustomer } from "@/modules/crm/profiles";
import { publish } from "@/modules/realtime/bus";
import { hubKey, hubStatus, centralTotals, capture, receiveLocal } from "./hub";
import { distribute } from "./distribute";
type Viewer = { branchId: string; userId: string; roleCode: string | null };
const id = z.string().length(26);
const units = z.int().min(0).max(2000000000);
export const branchAction = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create"),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{1,10}$/),
    name: z.string().trim().min(2).max(150),
    address: z.string().trim().min(3).max(255),
    taxCode: z.string().trim().max(20),
    phone: z.string().trim().max(30),
  }),
  z.object({ op: z.literal("assign"), dest: id, userId: id, roleId: id }),
  z.object({ op: z.literal("moveStaff"), dest: id, employeeId: id }),
  z.object({
    op: z.literal("send"),
    dest: id,
    items: z
      .array(z.object({ id, qty: units.min(1) }))
      .min(1)
      .max(100),
  }),
  z.object({
    op: z.literal("receive"),
    transferId: id,
    items: z
      .array(z.object({ id, qty: units }))
      .min(1)
      .max(100),
  }),
  z.object({ op: z.literal("copy"), dest: id }),
  z.object({
    op: z.literal("share"),
    dest: id,
    phone: z
      .string()
      .trim()
      .regex(/^0\d{9}$/),
  }),
  z.object({
    op: z.literal("hub"),
    enabled: z.boolean(),
    hold: z.boolean(),
    from: z.iso.date(),
    to: z.iso.date(),
  }),
]);
export async function memberships(userId: string) {
  const active = { active: true, deletedAt: null };
  const rows = await prisma.userBranchRole.findMany({
    where: { userId, user: active, branch: active, role: { deletedAt: null } },
    include: { branch: true, role: true },
    orderBy: { branch: { name: "asc" } },
  });
  return rows
    .filter((r) => r.role.branchId === r.branchId && (rows.length === 1 || isAdmin(r.role.code)))
    .map((r) => ({
      id: r.branch.id,
      name: r.branch.name,
      code: r.branch.code,
      role: r.role.name,
      owner: isAdmin(r.role.code),
    }));
}
export async function branchDesk(u: Viewer, requested?: string, scope = "all", end?: string) {
  if (!isAdmin(u.roleCode)) throw forbidden();
  const { userId, branchId } = u;
  const branches = (await memberships(userId)).filter((b) => b.owner);
  const ids = branches.map((r) => r.id);
  if (!ids.includes(branchId)) throw forbidden();

  if (scope !== "all" && !ids.includes(scope)) throw forbidden("Không có quyền xem chi nhánh này.");
  const selected = scope === "all" ? ids : [scope];
  const day = requested ?? (await currentDay(branchId));
  const { to } = range({ from: day, to: end ?? day });
  const [report, currentPeople, roles, stock, transfers, totals, local, waiting] =
    await Promise.all([
      branchReport(selected, day, to),
      selected.includes(branchId) ? null : branchStaff(branchId),
      prisma.role.findMany({
        where: {
          branchId: { in: ids },
          deletedAt: null,
          OR: [{ code: null }, { code: { notIn: ADMIN_CODES } }],
        },
        select: { id: true, name: true, branchId: true },
      }),
      prisma.ingredient.findMany({
        where: { branchId },
        select: { id: true, code: true, name: true, unit: true },
      }),
      prisma.stockTransfer.findMany({
        where: {
          branchId: { in: ids },
          destination: { in: ids },
          OR: [{ branchId }, { destination: branchId }],
        },
        include: { items: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      centralTotals(selected, day),
      hubStatus(prisma, branchId),
      prisma.syncLog.count({ where: { branchId, sentAt: null } }),
    ]);
  return {
    branches,
    day,
    scope,
    to,
    report,
    users: (currentPeople ?? report.staff.filter((p) => p.branchId === branchId)).filter(
      (p) => p.active,
    ),
    roles,
    stock,
    branchId,
    local,
    waiting,
    totals,
    transfers: transfers.map((t) => ({
      ...t,
      createdAt: t.createdAt.toISOString(),
      receivedAt: t.receivedAt?.toISOString() ?? null,
    })),
  };
}
async function run(tx: Tx, a: AuditActor, userId: string, d: z.infer<typeof branchAction>) {
  const { branchId } = a;

  if ("dest" in d && branchId === d.dest) throw badRequest("Phải chọn chi nhánh khác");
  if (d.op !== "assign" && d.op !== "moveStaff")
    await requireBranchAdmin(tx, userId, "dest" in d ? [branchId, d.dest] : [branchId]);
  switch (d.op) {
    case "create": {
      const { code, name, address, phone, taxCode } = d;
      if (await tx.branch.count({ where: { code } })) throw ruleViolation("Mã chi nhánh đã dùng");
      const b = await tx.branch.create({ data: { code, name, address, phone, taxCode } });
      for (const [code, def] of Object.entries(DEFAULT_ROLES)) {
        const role = await tx.role.create({
          data: {
            branchId: b.id,
            code,
            name: def.name,
            isSystem: code === "OWNER",
            permissions: {
              create: Object.entries(def.grants).map(([permission, scope]) => ({
                permission,
                scope: scope as Scope,
              })),
            },
          },
        });
        if (code === "OWNER")
          await tx.userBranchRole.create({ data: { branchId: b.id, userId, roleId: role.id } });
      }
      await tx.setting.createMany({
        data: Object.entries({ name, address, phone, taxCode }).map(([field, value]) => ({
          key: "store." + field,
          branchId: b.id,
          value,
          updatedBy: userId,
        })),
      });
      await listChannels(b.id, tx);
      await ensurePaymentMethods(b.id, tx);
      return { id: b.id };
    }

    case "assign":
    case "moveStaff":
      if (d.op === "assign" && d.userId === userId) throw forbidden();
      return moveStaff(tx, branchId, d, userId);
    case "share": {
      const source = await tx.customer.findFirst({
        where: { branchId, phone: d.phone, deletedAt: null },
      });
      if (!source) throw badRequest("Khách chưa có hồ sơ ở chi nhánh này");
      await lockCustomer(tx, branchId, source.id);
      const dest = await tx.customer.findFirst({ where: { branchId: d.dest, phone: d.phone } });
      if (dest) await lockCustomer(tx, d.dest, dest.id);
      if (
        dest &&
        (dest.deletedAt ||
          dest.name !== source.name ||
          (dest.walletId && dest.walletId !== source.walletId))
      )
        throw ruleViolation("Hai hồ sơ khác tên hoặc đã liên kết ví khác. Hãy kiểm tra lại.");
      const walletId = source.walletId ?? newId();
      await tx.customer.update({ where: { id: source.id }, data: { walletId } });
      if (dest) await tx.customer.update({ where: { id: dest.id }, data: { walletId } });
      else
        await tx.customer.create({
          data: {
            branchId: d.dest,
            createdBy: userId,
            name: source.name,
            phone: source.phone,
            walletId,
          },
        });
      return { id: source.id };
    }
    case "send": {
      distinct(d.items.map((i) => i.id));
      const policy = await lockBooks(tx, branchId);
      if (!policy?.enabled) throw ruleViolation("Bật quản lý kho trước khi chuyển");
      const h = header(a, await currentDay(branchId));
      await checkPeriod(tx, h);
      // Các đơn đã thu đủ có thể còn chờ tác vụ xuất kho.
      await flushSales(tx, branchId);
      const t = await tx.stockTransfer.create({ data: { branchId, destination: d.dest } });
      for (const line of d.items) {
        const i = await material(tx, branchId, line.id);
        if ((await balance(tx, i, h.businessDay)).qty < line.qty)
          throw ruleViolation("Không đủ tồn kho của " + i.name);
        const posted = await move(tx, h, i, -line.qty, {
          kind: "TRANSFER_OUT",
          sourceId: t.id,
          sourceCode: "CK-" + t.id.slice(-8),
        });
        await tx.stockTransferItem.create({
          data: {
            transferId: t.id,
            ingredientId: i.id,
            code: i.code,
            unit: i.unit,
            sent: line.qty,
            value: -posted.value,
          },
        });
      }
      return { id: t.id };
    }
    case "receive": {
      distinct(d.items.map((i) => i.id));
      const policy = await lockBooks(tx, branchId);
      if (!policy?.enabled) throw ruleViolation("Bật quản lý kho trước khi nhận");
      const h = header(a, await currentDay(branchId));
      await checkPeriod(tx, h);
      await flushSales(tx, branchId);
      const t = await tx.stockTransfer.findFirst({
        where: { id: d.transferId, destination: branchId, receivedAt: null },
        include: { items: true },
      });
      if (!t || t.items.length !== d.items.length)
        throw ruleViolation("Phiếu đã nhận hoặc thiếu dòng hàng");
      await requireBranchAdmin(tx, userId, [t.branchId]);
      const claimed = await tx.stockTransfer.updateMany({
        where: { id: t.id, destination: branchId, receivedAt: null },
        data: { receivedAt: new Date() },
      });
      if (!claimed.count) throw ruleViolation("Phiếu đã nhận");
      for (const r of t.items) {
        const qty = d.items.find((i) => i.id === r.id)?.qty;
        if (qty === undefined) throw badRequest("Nhập đủ số thực nhận");
        const origin = await material(tx, t.branchId, r.ingredientId);
        const i = await tx.ingredient.upsert({
          where: { branchId_code: { branchId, code: r.code } },
          create: {
            branchId,
            code: r.code,
            name: origin.name,
            groupName: origin.groupName,
            kind: origin.kind,
            unit: r.unit,
            costMode: origin.costMode,
            unitCost: origin.unitCost,
            minMilli: 0,
            maxMilli: 0,
          },
          update: {},
        });
        if (i.unit !== r.unit || i.kind !== origin.kind)
          throw ruleViolation("Mã hàng khác loại hoặc đơn vị");
        if (qty)
          await move(
            tx,
            h,
            i,
            qty,
            {
              kind: "TRANSFER_IN",
              sourceId: t.id,
              sourceCode: "CK-" + t.id.slice(-8),
              note: "Chênh lệch " + (qty - r.sent) / 1000 + " " + r.unit,
            },
            mulRatio(r.value, qty, r.sent),
          );
        await tx.stockTransferItem.update({ where: { id: r.id }, data: { received: qty } });
      }
      return { id: t.id };
    }
    case "hub": {
      await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId} FOR UPDATE`;
      const key = hubKey(branchId),
        value = { enabled: d.enabled, hold: d.hold };
      await tx.extensionSetting.upsert({
        where: { branchId_name: key },
        create: { ...key, value },
        update: { value },
      });
      if (d.enabled) await capture(tx, branchId, d.from, d.to);
      return { id: branchId };
    }
    case "copy": {
      await tx.$queryRaw`SELECT id FROM branches WHERE id=${d.dest} FOR UPDATE`;
      return { id: d.dest, ...(await distribute(tx, branchId, d.dest)) };
    }
  }
}
export async function manageBranch(
  a: AuditActor,
  d: z.infer<typeof branchAction>,
  key: string | null,
) {
  const userId = a.userId;
  if (!userId) throw forbidden();
  let affected: string[] = [];
  const result = await runIdempotent(key, a, "branch." + d.op, d, async (tx) => {
    const res = await run(tx, a, userId, d);
    if ("affected" in res) affected = res.affected ?? [];
    await writeAudit(tx, a, {
      action: "branch." + d.op,
      entityType: "branch",
      entityId: res.id,
      after: d.op === "share" ? { dest: d.dest } : d.op === "assign" ? { ...d, affected } : d,
    });
    return res;
  });
  if (d.op === "assign")
    for (const branchId of affected) publish({ branchId, type: "staff.moved", data: d.userId });
  if (d.op === "create") publish({ branchId: a.branchId, type: "branches.changed" });
  if (d.op === "copy") publish({ branchId: d.dest, type: "menu.changed" });
  if (d.op === "hub" && d.enabled && !d.hold) await receiveLocal(a.branchId);
  return result;
}
