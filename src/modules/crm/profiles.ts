import "server-only";
import { walletFeatures } from "./wallet-config";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { badRequest, notFound, conflict } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { customerSchema } from "@/modules/payments/customer-input";

export const id = z.string().length(26);
export const money = z.number().int().min(0).max(2_000_000_000);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
export const profileSchema = customerSchema.extend({
  birthday: z
    .union([z.iso.date(), z.literal("")])
    .nullish()
    .transform((v) => v || null),
  gender: optional(20),
  address: optional(255),
  company: optional(191),
  taxCode: optional(30),
  email: z
    .union([z.email().max(191), z.literal("")])
    .nullish()
    .transform((v) => v || null),
  debtLimit: money.default(0),
  groupIds: z.array(id).max(100).default([]),
});
export const policySchema = z.object({
  enabled: z.boolean().default(false),
  earnEvery: money.min(1).default(10000),
  redeemValue: money.min(1).default(1000),
  minPoints: money.default(50),
  maxPercent: money.min(1).max(100).default(50),
  earnDiscount: z.boolean().default(true),
  earnRedeemed: z.boolean().default(false),
  debtEnabled: z.boolean().default(false),
});
export type Policy = z.infer<typeof policySchema>;
export const tierSchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(100),
  threshold: money,
  discountBp: money.max(10000),
  benefit: z.string().trim().max(255).default(""),
});
export const filters = z.object({
  spend: money.default(0),
  days: money.max(36500).default(0),
  points: money.default(0),
  debt: z.boolean().default(false),
  birthday: money.max(12).default(0),
});
export const groupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  conditions: filters.nullable(),
});
type Db = typeof prisma | Tx;
export async function policy(db: Db, branchId: string) {
  const rules = policySchema.parse((await db.crmPolicy.findUnique({ where: { branchId } })) ?? {});
  return walletFeatures().debt ? rules : { ...rules, debtEnabled: false };
}
export function matchesGroup(
  c: { spend: number; days: number | null; points: number; debt: number; birthday: string | null },
  f: z.infer<typeof filters>,
) {
  return (
    c.spend >= f.spend &&
    (!f.days || (c.days !== null && c.days >= f.days)) &&
    (!f.points || c.points >= f.points) &&
    (!f.debt || c.debt > 0) &&
    (!f.birthday || Number(c.birthday?.slice(5, 7)) === f.birthday)
  );
}
export async function lockCustomer(tx: Tx, branchId: string, customerId: string) {
  const c = await tx.customer.findFirst({
    where: { id: customerId, branchId, deletedAt: null },
    select: { walletId: true },
  });
  if (!c) throw notFound("Khách hàng không tồn tại");
  const rows = await tx.$queryRaw<
    { id: string; wallet_id: string | null }[]
  >`SELECT id,wallet_id FROM customers WHERE (id=${customerId} OR wallet_id=${c.walletId}) AND deleted_at IS NULL ORDER BY id FOR UPDATE`;
  if (!rows.some((r) => r.id === customerId && r.wallet_id === c.walletId))
    throw conflict("Liên kết khách vừa thay đổi, hãy thử lại");
}

// Dùng cùng một mốc thời gian khi xếp hạng, tính nhóm và hiển thị báo cáo.
export async function profiles(db: Db, branchId: string, ids?: string[], now = new Date()) {
  if (ids && !ids.length) return [];
  const day = businessDay(now, "00:00");
  const yearAgo = new Date(now);
  yearAgo.setUTCFullYear(now.getUTCFullYear() - 1);
  const customers = await db.customer.findMany({
    where: { branchId, deletedAt: null, id: ids ? { in: ids } : undefined },
    include: { memberships: true },
    orderBy: { updatedAt: "desc" },
  });
  if (!customers.length) return [];
  const where = { branchId, customerId: ids ? { in: ids } : undefined };
  const wallets = customers.flatMap((c) => (c.walletId ? [c.walletId] : []));
  const shared = wallets.length
    ? await db.customer.findMany({
        where: { walletId: { in: wallets }, deletedAt: null },
        select: { id: true, walletId: true },
      })
    : [];
  const cashWhere = shared.length
    ? { customerId: { in: [...new Set([...customers, ...shared].map((c) => c.id))] } }
    : where;
  const [tiers, groups, orders, points, debts, cards] = await Promise.all([
    db.customerTier.findMany({ where: { branchId }, orderBy: { threshold: "desc" } }),
    db.customerGroup.findMany({ where: { branchId }, orderBy: { name: "asc" } }),
    db.order.findMany({
      where: { ...where, customerId: ids ? { in: ids } : { not: null }, status: "COMPLETED" },
      select: {
        customerId: true,
        completedAt: true,
        total: true,
        refunds: { select: { amount: true } },
      },
      orderBy: { completedAt: "desc" },
    }),
    db.pointTransaction.groupBy({ by: ["customerId"], where: cashWhere, _sum: { amount: true } }),
    db.customerDebt.groupBy({ by: ["customerId"], where, _sum: { amount: true } }),
    db.prepaidTransaction.groupBy({ by: ["customerId"], where: cashWhere, _sum: { amount: true } }),
  ]);
  const sums = new Map<
    string,
    { spend: number; yearSpend: number; visits: number; last: string; days: number; recent: number }
  >();
  for (const o of orders) {
    if (!o.customerId || !o.completedAt) continue;
    const net = o.total - o.refunds.reduce((s, r) => s + r.amount, 0);
    const last = businessDay(o.completedAt, "00:00");
    const days = Math.floor((Date.parse(day) - Date.parse(last)) / 86400000);
    const s = sums.get(o.customerId) ?? {
      spend: 0,
      yearSpend: 0,
      visits: 0,
      last,
      days,
      recent: 0,
    };
    s.visits++;
    s.spend += net;
    if (o.completedAt >= yearAgo) s.yearSpend += net;
    if (days < 30) s.recent++;
    sums.set(o.customerId, s);
  }
  const balances = [points, debts, cards].map(
    (rows) => new Map(rows.map((r) => [r.customerId, r._sum.amount ?? 0])),
  );
  return customers.map(({ memberships, ...c }) => {
    const summary = sums.get(c.id) ?? {
      spend: 0,
      yearSpend: 0,
      visits: 0,
      last: null,
      days: null,
      recent: 0,
    };
    const tier = tiers.find((t) => summary.yearSpend >= t.threshold) ?? null;
    const wallet = c.walletId ? shared.filter((r) => r.walletId === c.walletId) : [c];
    const combined = (idx: number) =>
      wallet.reduce((sum, r) => sum + (balances[idx].get(r.id) ?? 0), 0);
    // Sổ vẫn lưu đủ phần phải thu hồi khi khách đã tiêu điểm trước lúc hoàn.
    // Điểm tích sau đó bù phần thiếu trước khi có thể dùng lại.
    const netPoints = combined(0);
    const record = {
      ...c,
      ...summary,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      deletedAt: null,
      tier,
      points: Math.max(0, netPoints),
      pointsToRecover: Math.max(0, -netPoints),
      debt: balances[1].get(c.id) ?? 0,
      prepaid: combined(2),
    };
    const groupIds = groups
      .filter((g) =>
        g.conditions
          ? matchesGroup(record, filters.parse(g.conditions))
          : memberships.some((m) => m.groupId === g.id),
      )
      .map((g) => g.id);
    return { ...record, groupIds, manualGroups: memberships.map((m) => m.groupId) };
  });
}
export type Profile = Awaited<ReturnType<typeof profiles>>[number];
export async function member(db: Db, branchId: string, customerId: string) {
  const c = (await profiles(db, branchId, [customerId]))[0];
  if (!c) throw notFound("Không tìm thấy khách hàng");
  return c;
}
export async function saveCustomer(
  tx: Tx,
  actor: AuditActor,
  input: z.output<typeof profileSchema>,
  customerId?: string,
) {
  const { groupIds, debtLimit, ...profile } = input;
  // Khi tắt công nợ, lưu hồ sơ không được ghi đè hạn mức đã cấu hình.
  const data = walletFeatures().debt ? { ...profile, debtLimit } : profile;
  const { branchId } = actor;
  if (customerId) await lockCustomer(tx, branchId, customerId);
  if (
    await tx.customer.findFirst({
      where: { branchId, phone: data.phone, ...(customerId ? { id: { not: customerId } } : {}) },
    })
  )
    throw conflict("Trùng số điện thoại " + data.phone);
  if (
    groupIds.length !==
    (await tx.customerGroup.count({
      where: { branchId, id: { in: groupIds }, conditions: { equals: Prisma.DbNull } },
    }))
  )
    throw badRequest("Chỉ chọn nhóm tự tạo của quán");
  const c = customerId
    ? await tx.customer.update({ where: { id: customerId }, data })
    : await tx.customer.create({ data: { ...data, branchId, createdBy: actor.userId } });
  if (c.walletId)
    await tx.customer.updateMany({
      where: { walletId: c.walletId, id: { not: c.id } },
      data: { name: c.name, phone: c.phone },
    });
  await tx.customerMembership.deleteMany({ where: { customerId: c.id } });
  if (groupIds.length)
    await tx.customerMembership.createMany({
      data: groupIds.map((groupId) => ({ customerId: c.id, groupId, branchId })),
    });
  await writeAudit(tx, actor, {
    action: "customer.save",
    entityType: "customer",
    entityId: c.id,
    entityLabel: c.name,
    after: { phone: c.phone, debtLimit: c.debtLimit, groupIds },
  });
  return c;
}
export const setupSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("customer"), id: id.optional(), data: profileSchema }),
  z.object({ action: z.literal("group"), data: groupSchema }),
  z.object({ action: z.literal("tier"), data: tierSchema }),
  z.object({ action: z.literal("policy"), data: policySchema }),
]);
export function saveSetup(actor: AuditActor, cmd: z.output<typeof setupSchema>) {
  return transaction(async (tx) => {
    const { branchId } = actor;
    if (cmd.action === "customer") return saveCustomer(tx, actor, cmd.data, cmd.id);
    if (cmd.action === "group")
      await tx.customerGroup.create({
        data: { branchId, name: cmd.data.name, conditions: cmd.data.conditions ?? Prisma.DbNull },
      });
    if (cmd.action === "policy") {
      const { debtEnabled, ...points } = cmd.data;
      const data = walletFeatures().debt ? { ...points, debtEnabled } : points;
      await tx.crmPolicy.upsert({
        where: { branchId },
        create: { branchId, ...data },
        update: data,
      });
      await writeAudit(tx, actor, { action: "crm.policy", after: data });
      return { ok: true };
    }
    if (cmd.action === "tier") {
      const { id, ...data } = cmd.data;
      if (id) {
        if (!(await tx.customerTier.updateMany({ where: { branchId, id }, data })).count)
          throw notFound("Không tìm thấy hạng");
      } else await tx.customerTier.create({ data: { ...data, branchId } });
    }
    await writeAudit(tx, actor, { action: "crm." + cmd.action, after: cmd.data });
    return { ok: true };
  });
}
/** Số dư thẻ theo ví chung. Chi tiết giao dịch vẫn thuộc chi nhánh phát sinh. */
export async function walletCards(c: Pick<Profile, "walletId" | "branchId" | "id">) {
  const cards = await prisma.prepaidCard.findMany({
    where: c.walletId
      ? { customer: { walletId: c.walletId, deletedAt: null } }
      : { branchId: c.branchId, customerId: c.id },
    select: { id: true, code: true, movements: { select: { amount: true } } },
    orderBy: { id: "asc" },
  });
  return cards.map(({ id, code, movements }) => ({
    id,
    code,
    balance: movements.reduce((sum, row) => sum + row.amount, 0),
  }));
}

export async function detail(branchId: string, customerId: string) {
  const where = { branchId, customerId };
  const c = await member(prisma, branchId, customerId);
  const orderBy = { createdAt: "desc" as const };
  const [orders, points, debts, cards, prepaid] = await Promise.all([
    prisma.order.findMany({
      where: { ...where, status: "COMPLETED" },
      orderBy: { completedAt: "desc" },
      select: {
        id: true,
        code: true,
        completedAt: true,
        total: true,
        tables: { select: { table: { select: { name: true } } } },
        items: {
          where: { parentId: null, status: { not: "CANCELLED" } },
          select: { name: true, quantity: true, returnedQty: true },
        },
        refunds: { select: { amount: true } },
      },
    }),
    prisma.pointTransaction.findMany({ where, orderBy }),
    prisma.customerDebt.findMany({ where, orderBy }),
    walletCards(c),
    prisma.prepaidTransaction.findMany({ where, orderBy }),
  ]);
  const food = new Map<string, number>();
  const history = orders.map((o) => {
    const items = o.items.filter((i) => Number(i.quantity) > Number(i.returnedQty));
    for (const name of new Set(items.map((i) => i.name))) food.set(name, (food.get(name) ?? 0) + 1);
    return {
      id: o.id,
      code: o.code,
      day: businessDay(o.completedAt!, "00:00"),
      tables: o.tables.map((t) => t.table.name).join(", "),
      items: items.map((i) => i.name).join(", "),
      total: o.total - o.refunds.reduce((s, r) => s + r.amount, 0),
      points: points.filter((p) => p.orderId === o.id).reduce((s, p) => s + p.amount, 0),
    };
  });
  return {
    wallet: walletFeatures(),
    customer: c,
    history,
    points,
    debts,
    prepaid,
    cards,
    favorites: [...food].sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}
