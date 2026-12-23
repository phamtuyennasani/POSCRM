import { requireBranchAdmin } from "@/modules/auth/branch-access";
import "server-only";
import { mapLimit } from "@/lib/map-limit";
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
import { getSettings } from "@/modules/settings/settings";
import { hubKey, hubStatus, centralTotals, capture, receiveLocal } from "./hub";
import { distribute } from "./distribute";
import { mainBranchId, setMainBranch } from "./main-branch";
type Viewer = { branchId: string; userId: string; roleCode: string | null };
const id = z.string().length(26);
const units = z.int().min(0).max(2000000000);
const place = {
  name: z.string().trim().min(2).max(150),
  address: z.string().trim().min(3).max(255),
  taxCode: z.string().trim().max(20),
  phone: z.string().trim().max(30),
  /** Đặt làm chi nhánh chính. Bỏ trống thì giữ nơi đang là chính. */
  main: z.boolean().optional(),
};
export const branchAction = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create"),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{1,10}$/),
    ...place,
  }),
  z.object({ op: z.literal("update"), target: id, ...place }),
  z.object({ op: z.literal("active"), target: id, active: z.boolean() }),
  z.object({ op: z.literal("main"), target: id }),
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
/** Nơi làm việc của một tài khoản, chi nhánh chính đứng đầu rồi tới tên. */
export async function memberships(userId: string) {
  const active = { active: true, deletedAt: null };
  const [found, main] = await Promise.all([
    prisma.userBranchRole.findMany({
      where: { userId, user: active, branch: active, role: { deletedAt: null } },
      include: { branch: true, role: true },
    }),
    mainBranchId(),
  ]);
  // Xếp theo số trong tên: "Chi nhánh 2" đứng trước "Chi nhánh 10"
  const rows = found.sort(
    (a, b) =>
      Number(b.branchId === main) - Number(a.branchId === main) ||
      a.branch.name.localeCompare(b.branch.name, "vi", { numeric: true }),
  );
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
/** Các chi nhánh đang hoạt động mà người này làm chủ, chi nhánh chính đứng đầu. */
export async function ownedBranches(userId: string) {
  return (await memberships(userId))
    .filter((b) => b.owner)
    .map(({ id, name, code }) => ({
      id,
      name,
      code,
    }));
}

/** Danh sách chi nhánh chủ quán có quyền, gồm cả nơi đang tắt để còn bật lại được (6H.11). */
export async function branchDirectory(userId: string) {
  const [rows, main] = await Promise.all([
    prisma.userBranchRole.findMany({
      where: {
        userId,
        branch: { deletedAt: null },
        role: { deletedAt: null, code: { in: ADMIN_CODES } },
      },
      include: { branch: true, role: { select: { branchId: true } } },
      orderBy: [{ branch: { active: "desc" } }, { branch: { createdAt: "asc" } }],
    }),
    mainBranchId(),
  ]);
  return mapLimit(
    rows
      .filter((r) => r.role.branchId === r.branchId)
      .sort((a, b) => Number(b.branchId === main) - Number(a.branchId === main)),
    async ({ branch }) => {
      const [s, areas, tables, staff] = await Promise.all([
        getSettings(branch.id),
        prisma.area.count({ where: { branchId: branch.id, active: true, deletedAt: null } }),
        prisma.diningTable.count({
          where: { branchId: branch.id, active: true, deletedAt: null },
        }),
        branchStaff(branch.id),
      ]);
      return {
        id: branch.id,
        code: branch.code,
        name: branch.name,
        active: branch.active,
        main: branch.id === main,
        // Cài đặt chung là nơi hóa đơn lấy địa chỉ, nên hiện đúng giá trị đang in
        address: s["store.address"] || branch.address || "",
        phone: s["store.phone"] || branch.phone || "",
        taxCode: s["store.taxCode"] || branch.taxCode || "",
        areas,
        tables,
        staff: staff.filter((p) => p.active).length,
      };
    },
  );
}

/** Việc còn dở ở chi nhánh; còn thì chưa cho tắt vì tắt rồi không ai đăng nhập vào để làm nốt được. */
async function unfinished(tx: Tx, branchId: string) {
  const [orders, shift, transfers, bookings] = await Promise.all([
    tx.order.count({ where: { branchId, status: "OPEN" } }),
    tx.shift.count({ where: { branchId, openSlot: 1 } }),
    tx.stockTransfer.count({
      where: { receivedAt: null, OR: [{ branchId }, { destination: branchId }] },
    }),
    tx.reservation.count({
      where: { branchId, status: "BOOKED", startAt: { gte: new Date() } },
    }),
  ]);
  return [
    orders && `${orders} đơn chưa thu tiền`,
    shift && "ca bán hàng chưa kết",
    transfers && `${transfers} phiếu chuyển kho chưa nhận`,
    bookings && `${bookings} lịch đặt bàn sắp tới`,
  ].filter((x): x is string => !!x);
}

/** Chuyển dấu "chi nhánh chính" sang nơi khác; phải là admin của cả nơi cũ và nơi mới. */
async function changeMain(tx: Tx, userId: string, target: string) {
  const { active, name } = await tx.branch.findUniqueOrThrow({ where: { id: target } });
  if (!active) throw ruleViolation(`${name} đang tắt. Bật chi nhánh này trước khi đặt làm chính.`);
  const now = await mainBranchId(tx);
  if (now === target) return name;
  if (now) await requireBranchAdmin(tx, userId, [now]);
  await setMainBranch(tx, target, userId);
  return name;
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
async function run(
  tx: Tx,
  a: AuditActor,
  userId: string,
  d: z.infer<typeof branchAction>,
  sessionId: string | null,
) {
  const { branchId } = a;

  if ("dest" in d && branchId === d.dest) throw badRequest("Phải chọn chi nhánh khác");
  if (d.op === "update" || d.op === "active" || d.op === "main")
    await requireBranchAdmin(tx, userId, [d.target], { includeOff: true });
  else if (d.op !== "assign" && d.op !== "moveStaff")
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
      if (d.main) await changeMain(tx, userId, b.id);
      return { id: b.id, label: name };
    }

    case "update": {
      const { target, name, address, phone, taxCode } = d;
      await tx.branch.update({ where: { id: target }, data: { name, address, phone, taxCode } });
      for (const [field, value] of Object.entries({ address, phone, taxCode })) {
        const at = { branchId: target, key: "store." + field };
        await tx.setting.upsert({
          where: { branchId_key: at },
          create: { ...at, value, updatedBy: userId },
          update: { value, updatedBy: userId },
        });
      }
      if (d.main) await changeMain(tx, userId, target);
      return { id: target, label: name };
    }
    case "main":
      return { id: d.target, label: await changeMain(tx, userId, d.target) };
    case "active": {
      await tx.$queryRaw`SELECT id FROM branches WHERE id=${d.target} FOR UPDATE`;
      if (!d.active) {
        if ((await mainBranchId(tx)) === d.target)
          throw ruleViolation(
            "Đây là chi nhánh chính. Chọn chi nhánh khác làm chi nhánh chính rồi mới tắt được nơi này.",
          );
        const left = await unfinished(tx, d.target);
        if (left.length) throw ruleViolation(`Chưa tắt được: còn ${left.join(", ")}.`);
      }
      const { name: label } = await tx.branch.update({
        where: { id: d.target },
        data: { active: d.active },
      });
      if (d.active) return { id: d.target, label };
      const next = await tx.userBranchRole.findFirst({
        where: {
          userId,
          branch: { active: true, deletedAt: null },
          role: { deletedAt: null, code: { in: ADMIN_CODES } },
        },
        orderBy: { branch: { createdAt: "asc" } },
        select: { branchId: true },
      });
      if (!next) throw ruleViolation("Phải còn ít nhất một chi nhánh đang hoạt động.");
      // Phiên của chính người tắt có thể thuộc nơi này; chuyển sang nơi khác để họ không bị đăng xuất
      if (sessionId)
        await tx.session.updateMany({
          where: { id: sessionId, userId, branchId: d.target },
          data: { branchId: next.branchId },
        });
      const at = { branchId: d.target, revokedAt: null };
      const open = await tx.session.findMany({ where: at, select: { id: true } });
      await tx.session.updateMany({ where: at, data: { revokedAt: new Date() } });
      return { id: d.target, label, revoked: open.map((s) => s.id) };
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
  sessionId: string | null = null,
) {
  const userId = a.userId;
  if (!userId) throw forbidden();
  let affected: string[] = [];
  let revoked: string[] = [];
  const result = await runIdempotent(key, a, "branch." + d.op, d, async (tx) => {
    const res = await run(tx, a, userId, d, sessionId);
    if ("revoked" in res) revoked = res.revoked ?? [];
    if ("affected" in res) affected = res.affected ?? [];
    await writeAudit(tx, a, {
      action: "branch." + d.op,
      entityType: "branch",
      entityId: res.id,
      entityLabel: "label" in res ? res.label : undefined,
      after:
        d.op === "create" || d.op === "update"
          ? {
              ...(d.op === "create" && { ma: d.code }),
              ten: d.name,
              dia_chi: d.address,
              so_dien_thoai: d.phone,
              ma_so_thue: d.taxCode,
              ...(d.main && { chi_nhanh_chinh: true }),
            }
          : d.op === "main"
            ? { chi_nhanh_chinh: true }
            : d.op === "active"
              ? { dang_dung: d.active }
              : d.op === "share"
                ? { dest: d.dest }
                : d.op === "assign"
                  ? { ...d, affected }
                  : d,
    });
    return res;
  });
  if (d.op === "assign")
    for (const branchId of affected) publish({ branchId, type: "staff.moved", data: d.userId });
  if (d.op === "create" || d.op === "update" || d.op === "active" || d.op === "main")
    publish({ branchId: a.branchId, type: "branches.changed" });
  if (d.op === "active")
    for (const id of revoked) publish({ branchId: d.target, type: "session.revoked", data: id });
  if (d.op === "copy") publish({ branchId: d.dest, type: "menu.changed" });
  if (d.op === "hub" && d.enabled && !d.hold) await receiveLocal(a.branchId);
  return result;
}
