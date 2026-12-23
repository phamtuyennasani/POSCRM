import "server-only";
import { mapLimit } from "@/lib/map-limit";
import { walletFeatures } from "./wallet-config";
import { prisma } from "@/lib/db";
import { businessDay, localParts } from "@/lib/business-day";
import { profiles, policy } from "./profiles";
import { timing, ruleSchema } from "./discounts";

/** Khách của chi nhánh `branchId`; `also` thêm khách các chi nhánh khác khi chủ quán xem gộp (4.1.16). */
export async function overview(branchId: string, also: string[] = []) {
  const ids = [branchId, ...also.filter((id) => id !== branchId)];
  const where = { branchId: { in: ids } };
  const [customers, groups, tiers, rules, manual, received, returned, kept] = await Promise.all([
    mapLimit(ids, (id) => profiles(prisma, id)).then((lists) => lists.flat()),
    prisma.customerGroup.findMany({ where, orderBy: { name: "asc" } }),
    prisma.customerTier.findMany({ where: { branchId }, orderBy: { threshold: "asc" } }),
    policy(prisma, branchId),
    prisma.pointTransaction.findMany({
      where: { ...where, kind: "ADJUST" },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.prepaidTransaction.aggregate({
      where: { ...where, kind: { in: ["SELL", "TOPUP"] } },
      _sum: { amount: true },
    }),
    prisma.prepaidTransaction.aggregate({
      where: { ...where, kind: { in: ["PAY", "VOID"] } },
      _sum: { amount: true },
    }),
    prisma.reservationDeposit.aggregate({
      where: { ...where, kind: "KEEP" },
      _sum: { amount: true },
    }),
  ]);
  const users = await prisma.user.findMany({
    where: { id: { in: manual.map((m) => m.createdBy) } },
    select: { id: true, displayName: true },
  });
  const day = businessDay(new Date(), "00:00");
  const sales = customers.reduce((s, c) => s + c.spend, 0),
    visits = customers.reduce((s, c) => s + c.visits, 0);
  const recent = customers.filter((c) => c.recent);
  const repeat = recent.filter((c) => c.visits > 1).length;
  const week = new Set(
    Array.from({ length: 7 }, (_, i) =>
      new Date(Date.parse(day) + i * 864e5).toISOString().slice(5, 10),
    ),
  );
  return {
    wallet: walletFeatures(),
    customers,
    groups,
    tiers,
    rules,
    day,
    manual: manual.map((m) => ({
      name: m.customer.name,
      day: businessDay(m.createdAt, "00:00"),
      amount: m.amount,
      by: users.find((u) => u.id === m.createdBy)?.displayName ?? "",
      id: m.id,
      reason: m.reason,
    })),
    stats: {
      sales,
      average: visits ? Math.round(sales / visits) : 0,
      repeat: recent.length ? Math.round((repeat * 100) / recent.length) : 0,
      absent: customers.filter((c) => (c.days ?? 0) >= 60).length,
      birthday: customers.filter((c) => c.birthday && week.has(c.birthday.slice(5))).length,
      newCount: customers.filter(
        (c) => businessDay(new Date(c.createdAt), "00:00").slice(0, 7) === day.slice(0, 7),
      ).length,
      issued: received._sum.amount ?? 0,
      spent: Math.abs(returned._sum.amount ?? 0),
      kept: kept._sum.amount ?? 0,
      debt: customers.reduce((s, c) => s + c.debt, 0),
      points: customers.reduce((s, c) => s + c.points, 0),
    },
  };
}
export async function campaigns(branchId: string) {
  const where = { branchId, active: true, deletedAt: null },
    select = { id: true, name: true };
  const [rows, products, categories, groups, tiers] = await Promise.all([
    prisma.promotion.findMany({
      where: { branchId },
      orderBy: { createdAt: "desc" },
      include: {
        rule: true,
        codes: { include: { usage: { select: { orderId: true } } } },
        usages: {
          where: { order: { status: "COMPLETED" } },
          include: {
            order: {
              select: {
                code: true,
                total: true,
                completedAt: true,
                refunds: { select: { amount: true } },
              },
            },
          },
        },
      },
    }),
    prisma.product.findMany({ where, select, orderBy: { name: "asc" } }),
    prisma.category.findMany({ where, select }),
    prisma.customerGroup.findMany({ where: { branchId }, select }),
    prisma.customerTier.findMany({ where: { branchId }, select }),
  ]);
  const day = businessDay(new Date(), "00:00"),
    local = localParts(new Date());
  const programs = rows.map(({ rule, createdAt, usages, codes, ...row }) => {
    const r = ruleSchema.parse(rule?.config);
    const invoices = usages.map((u) => ({
      id: u.orderId,
      code: u.order.code,
      day: businessDay(u.order.completedAt!, "00:00"),
      amount: u.amount,
      revenue: u.order.total - u.order.refunds.reduce((s, r) => s + r.amount, 0),
    }));
    const saved = invoices.reduce((s, i) => s + i.amount, 0);
    return {
      ...row,
      createdAt: createdAt.toISOString(),
      rule: r,
      invoices,
      saved,
      revenue: invoices.reduce((s, i) => s + i.revenue, 0),
      status: !row.active
        ? "Đã dừng"
        : row.budget && saved >= row.budget
          ? "Hết ngân sách"
          : timing(r, day, local.hour * 60 + local.minute),
      codes: codes.map((c) => ({
        id: c.id,
        code: c.code,
        active: c.active,
        used: c.usage
          ? (invoices.find((i) => i.id === c.usage?.orderId)?.code ?? "Đang thu")
          : null,
      })),
    };
  });
  const month = programs
    .flatMap((p) => p.invoices)
    .filter((i) => i.day.slice(0, 7) === day.slice(0, 7));
  return {
    programs,
    products,
    categories,
    groups,
    tiers,
    stats: {
      count: month.length,
      saved: month.reduce((s, i) => s + i.amount, 0),
      revenue: [...new Map(month.map((i) => [i.id, i.revenue])).values()].reduce(
        (s, n) => s + n,
        0,
      ),
    },
  };
}

/** Gắn chi nhánh vào từng dòng khi gộp danh sách của nhiều nơi. */
const tagged = <T extends object>(rows: T[], branchId: string) =>
  rows.map((row) => ({ ...row, branchId }));

/**
 * Khuyến mại của các chi nhánh đang xem (quyết định 146): mỗi nơi tính bằng `campaigns` rồi nối danh sách và
 * cộng số. Món, nhóm món, nhóm khách, hạng mang theo chi nhánh để lúc tạo chỉ chọn được thứ của nơi đó.
 */
export async function campaignsOf(branchIds: string[]) {
  const parts = await mapLimit(branchIds, async (branchId) => ({
    branchId,
    ...(await campaigns(branchId)),
  }));
  const sum = (key: "count" | "saved" | "revenue") => parts.reduce((s, p) => s + p.stats[key], 0);
  return {
    programs: parts
      .flatMap((p) => p.programs)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    products: parts.flatMap((p) => tagged(p.products, p.branchId)),
    categories: parts.flatMap((p) => tagged(p.categories, p.branchId)),
    groups: parts.flatMap((p) => tagged(p.groups, p.branchId)),
    tiers: parts.flatMap((p) => tagged(p.tiers, p.branchId)),
    stats: { count: sum("count"), saved: sum("saved"), revenue: sum("revenue") },
  };
}
