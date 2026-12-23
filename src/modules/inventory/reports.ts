import "server-only";
import { prisma } from "@/lib/db";
import { allocate } from "@/lib/money";
import { toMilli } from "@/lib/quantity";
import { badRequest } from "@/lib/errors";
import { dayRange } from "@/modules/reports/sales";
import { addDays, ORDER_TYPE_LABEL } from "@/modules/reports/shared";
import { sumBy } from "@/modules/reports/merge";
import { currentDay, valuation } from "./ledger";
import type { Access } from "./commands";
import { z } from "zod";

export const rangeSchema = z.object({ from: z.iso.date(), to: z.iso.date() });
export type Range = z.infer<typeof rangeSchema>;
export function range(raw: Range) {
  const r = rangeSchema.parse(raw);
  if (r.from > r.to || addDays(r.from, 365) < r.to) throw badRequest("Chọn kỳ tối đa 366 ngày");
  return r;
}

export async function catalog(branchId: string) {
  const [ingredients, products, mods, recipes] = await Promise.all([
    prisma.ingredient.findMany({
      where: { branchId },
      include: { conversions: true },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { branchId, deletedAt: null },
      select: {
        name: true,
        price: true,
        id: true,
        code: true,
        variants: {
          where: { deletedAt: null },
          select: { id: true, price: true, name: true, code: true },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.modifier.findMany({
      where: { deletedAt: null, group: { branchId, deletedAt: null } },
      select: { id: true, name: true, group: { select: { name: true } }, price: true },
    }),
    prisma.recipe.findMany({ where: { branchId } }),
  ]);
  const targets = [
    ...products.flatMap((p) => [
      { target: "PRODUCT", id: p.id, name: p.name, price: p.price, code: p.code },
      ...p.variants.map((v) => ({
        target: "VARIANT",
        id: v.id,
        name: p.name + " · " + v.name,
        price: v.price,
        code: v.code,
      })),
    ]),
    ...mods.map((m) => ({
      target: "MODIFIER",
      id: m.id,
      name: m.group.name + " · " + m.name,
      price: m.price,
      code: null,
    })),
    ...ingredients
      .filter((i) => i.kind === "SEMI")
      .map((i) => ({ target: "SEMI", id: i.id, name: i.name, price: 0, code: i.code })),
  ];
  return { ingredients, targets, recipes };
}

export async function overview(branchId: string, access: Access, requested?: Range) {
  const today = await currentDay(branchId);
  const { from, to } = range(requested ?? { from: today.slice(0, 7) + "-01", to: today });
  const where = { branchId, businessDay: { gte: from, lte: to } };
  const [
    cat,
    policy,
    lock,
    suppliers,
    orders,
    paid,
    counts,
    start,
    moves,
    recent,
    pending,
    accounts,
    entries,
  ] = await Promise.all([
    catalog(branchId),
    prisma.stockPolicy.findUnique({ where: { branchId } }),
    prisma.periodLock.findFirst({ where: { branchId }, orderBy: { businessDay: "desc" } }),
    prisma.supplier.findMany({ where: { branchId }, orderBy: { name: "asc" } }),
    prisma.purchaseOrder.findMany({
      where: { branchId },
      orderBy: { createdAt: "desc" },
      include: { items: true, returns: true, costs: true },
    }),
    prisma.cashEntry.groupBy({
      by: ["supplierId"],
      where: { branchId, source: "PAY" },
      _sum: { amount: true },
    }),
    prisma.stockCount.findMany({
      where: { branchId, OR: [{ draft: true }, { businessDay: where.businessDay }] },
      orderBy: { createdAt: "desc" },
      include: { items: true },
    }),
    prisma.stockMovement.groupBy({
      by: ["ingredientId"],
      where: { branchId, businessDay: { lt: from } },
      _sum: { qtyMilli: true, value: true },
    }),
    prisma.stockMovement.findMany({
      where,
      orderBy: [{ businessDay: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.stockMovement.groupBy({
      by: ["ingredientId"],
      where: {
        branchId,
        kind: { in: ["SALE", "REFUND"] },
        businessDay: { gte: addDays(today, -6), lte: today },
      },
      _sum: { qtyMilli: true },
    }),
    prisma.stockEvent.count({ where: { branchId, postedAt: null } }),
    access.finance
      ? prisma.cashAccount.findMany({ where: { branchId }, orderBy: { createdAt: "asc" } })
      : [],
    access.finance ? prisma.cashEntry.findMany({ where, orderBy: { createdAt: "desc" } }) : [],
  ]);
  const opening = access.finance
    ? await prisma.cashEntry.groupBy({
        by: ["accountId"],
        where: { branchId, businessDay: { lt: from } },
        _sum: { amount: true },
      })
    : [];
  const creators =
    access.finance && entries.length
      ? await prisma.user.findMany({
          where: { id: { in: Array.from(new Set(entries.map((e) => e.createdBy))) } },
          select: { id: true, displayName: true },
        })
      : [];
  const ingredients = cat.ingredients.map((i) => {
    const b = start.find((s) => s.ingredientId === i.id)?._sum;
    const openingQty = Number(b?.qtyMilli ?? 0);
    const openingValue = Number(b?.value ?? 0);
    const changes = moves.filter((m) => m.ingredientId === i.id);
    let incoming = 0,
      outgoing = 0,
      value = openingValue,
      waste = 0;
    for (const m of changes) {
      const q = Number(m.qtyMilli);
      if (q > 0) incoming += q;
      else outgoing -= q;
      value += Number(m.value);
      if (["WASTE", "CANCEL", "CHECK"].includes(m.kind)) waste -= Number(m.value);
    }
    const qty = openingQty + incoming - outgoing;
    const weekly = Math.max(
      0,
      -Number(recent.find((s) => s.ingredientId === i.id)?._sum.qtyMilli ?? 0),
    );
    const minMilli = Number(i.minMilli),
      maxMilli = Number(i.maxMilli);
    const floor = Math.max(minMilli, Math.ceil(weekly / 7));
    const suggestion = qty <= floor ? Math.max(0, (maxMilli || floor) - qty) : 0;
    return {
      id: i.id,
      code: i.code,
      name: i.name,
      groupName: i.groupName,
      kind: i.kind,
      unit: i.unit,
      minMilli,
      maxMilli,
      unitCost: i.unitCost,
      costMode: i.costMode,
      conversions: i.conversions.map((c) => ({ unit: c.unit, factorMilli: Number(c.factorMilli) })),
      openingQty,
      openingValue,
      qty,
      incoming,
      outgoing,
      value,
      waste,
      weekly,
      suggestion,
      cost: valuation(i, { qty, value }, 1000),
    };
  });
  const targets = cat.targets.map((t) => {
    const lines = cat.recipes
      .filter((r) => r.target === t.target && r.targetId === t.id)
      .map((l) => ({ ingredientId: l.ingredientId, qtyMilli: Number(l.qtyMilli) }));
    const cost = lines.reduce((s, l) => {
      const i = ingredients.find((v) => v.id === l.ingredientId)!;
      return (
        s +
        valuation(
          cat.ingredients.find((v) => v.id === i.id)!,
          i,
          l.qtyMilli,
        )
      );
    }, 0);
    return { ...t, lines, cost };
  });
  const vendors = suppliers.map((s) => {
    const bills = orders.filter((o) => o.supplierId === s.id && !o.draft);
    const sumPaid = -Number(paid.find((p) => p.supplierId === s.id)?._sum.amount ?? 0);
    const debt =
      s.openingDebt +
      bills.reduce(
        (v, b) => v + b.total - b.paid - b.returns.reduce((r, n) => r + n.amount, 0),
        0,
      ) -
      sumPaid;
    const total = bills
      .filter((o) => o.businessDay >= from && o.businessDay <= to)
      .reduce((v, b) => v + b.total, 0);
    return {
      id: s.id,
      name: s.name,
      code: s.code,
      phone: s.phone,
      address: s.address,
      openingDebt: s.openingDebt,
      sumPaid,
      debt,
      total,
      last: bills[0]?.businessDay,
    };
  });
  const funds = accounts.map((a) => {
    const b = opening.find((r) => r.accountId === a.id)?._sum.amount ?? 0;
    return {
      id: a.id,
      name: a.name,
      kind: a.kind,
      auto: !!a.autoKind,
      opening: b,
      balance: b + entries.filter((e) => e.accountId === a.id).reduce((s, e) => s + e.amount, 0),
    };
  });
  return {
    today,
    from,
    to,
    access,
    enabled: policy?.enabled ?? false,
    allowNegative: policy?.allowNegative ?? false,
    locked: lock?.businessDay,
    pending,
    ingredients,
    targets,
    vendors,
    funds,
    entries: entries.map((e) => ({
      id: e.id,
      by: creators.find((c) => c.id === e.createdBy)?.displayName ?? "—",
      accountId: e.accountId,
      amount: e.amount,
      category: e.category,
      source: e.source,
      sourceId: e.sourceId,
      day: e.businessDay,
      include: e.includeInProfit,
      note: e.note,
      supplierId: e.supplierId,
    })),
    orders: orders.map((o) => ({
      id: o.id,
      code: o.code,
      day: o.businessDay,
      draft: o.draft,
      supplierId: o.supplierId,
      total: o.total,
      accountId: o.accountId,
      paid: o.paid,
      discount: o.discount,
      costs: o.costs.map((c) => ({ label: c.label, amount: c.amount })),
      returned: o.returns.reduce((s, r) => s + r.amount, 0),
      items: o.items.map((i) => ({
        id: i.id,
        ingredientId: i.ingredientId,
        price: i.price,
        unit: i.unit,
        quantity: Number(i.quantity),
        qty: Number(i.qtyMilli),
        value: i.value,
        returned: o.returns
          .filter((r) => r.itemId === i.id)
          .reduce((s, r) => s + Number(r.qtyMilli), 0),
      })),
    })),
    counts: counts.map((c) => ({
      id: c.id,
      code: c.code,
      day: c.businessDay,
      draft: c.draft,
      items: c.items.map((l) => ({
        ingredientId: l.ingredientId,
        expected: Number(l.expected),
        actual: Number(l.actual),
        varianceValue: Number(l.varianceValue),
      })),
    })),
    moves: moves.map((m) => ({
      id: m.id,
      ingredientId: m.ingredientId,
      kind: m.kind,
      day: m.businessDay,
      code: m.sourceCode,
      sourceId: m.sourceId,
      itemId: m.itemId,
      qty: Number(m.qtyMilli),
      value: Number(m.value),
      note: m.note,
    })),
  };
}
export type Dashboard = Awaited<ReturnType<typeof overview>>;

type Part<T> = { branchId: string; data: T };
const newest = (a: { id: string }, b: { id: string }) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi");

/**
 * Sổ kho, quỹ của nhiều chi nhánh ghép lại để xem tổng. Mỗi nơi vẫn tính bằng `overview` của riêng nơi đó: dòng
 * nào cũng mang mã chi nhánh, tiền thì màn hình cộng được, còn tồn kho mỗi nơi một kho nên chỉ xếp cạnh nhau.
 * Thứ không cộng được (ngày bán hàng, khóa sổ, cảnh báo tồn, quyền) giữ riêng từng nơi trong `places`.
 */
export function mergeOverviews(parts: Part<Dashboard>[]) {
  const all = parts.map((p) => p.data);
  // Một chi nhánh thì giữ nguyên thứ tự cơ sở dữ liệu trả về, nhiều nơi mới phải xếp lại
  const rows = <T>(pick: (d: Dashboard) => T[], order?: (a: T, b: T) => number) => {
    const list = parts.flatMap((p) =>
      pick(p.data).map((row) => ({ ...row, branchId: p.branchId })),
    );
    return order && parts.length > 1 ? list.sort(order) : list;
  };
  // Nút chung của cả trang chỉ hiện khi nơi nào cũng được phép; quyền của từng nơi nằm trong `places`
  const access: Access = {
    admin: all.every((d) => d.access.admin),
    finance: all.every((d) => d.access.finance),
    export: all.every((d) => d.access.export),
  };
  return {
    today: all
      .map((d) => d.today)
      .sort()
      .at(-1)!,
    from: all.map((d) => d.from).sort()[0],
    to: all
      .map((d) => d.to)
      .sort()
      .at(-1)!,
    access,
    pending: all.reduce((n, d) => n + d.pending, 0),
    places: parts.map(({ branchId, data: d }) => ({
      branchId,
      today: d.today,
      access: d.access,
      enabled: d.enabled,
      allowNegative: d.allowNegative,
      locked: d.locked,
      pending: d.pending,
    })),
    ingredients: rows((d) => d.ingredients, byName),
    targets: rows((d) => d.targets),
    vendors: rows((d) => d.vendors, byName),
    funds: rows((d) => d.funds),
    entries: rows((d) => d.entries, newest),
    orders: rows((d) => d.orders, newest),
    counts: rows((d) => d.counts, newest),
    // Xếp theo ngày, trong một ngày giữ thứ tự ghi sổ của từng kho để số tồn lũy kế trên thẻ kho không lệch
    moves: rows(
      (d) => d.moves,
      (a, b) => a.day.localeCompare(b.day),
    ),
  };
}
export type Combined = ReturnType<typeof mergeOverviews>;

type Metric = { name: string; revenue: number; cogs: number; qty: number; fees: number };
function group(
  map: Map<string, Metric>,
  key: string,
  name: string,
  revenue: number,
  cogs: number,
  qty: number,
  fees = 0,
) {
  const r = map.get(key) ?? { name, revenue: 0, cogs: 0, qty: 0, fees: 0 };
  r.revenue += revenue;
  r.cogs += cogs;
  r.qty += qty;
  r.fees += fees;
  map.set(key, r);
}
function list(map: Map<string, Metric>) {
  return Array.from(map.values(), (r) => ({ ...r, profit: r.revenue - r.cogs - r.fees })).sort(
    (a, b) => b.profit - a.profit,
  );
}
/** Xếp loại món so với mức bán trung bình và tỷ suất lãi gộp chung. */
function rated<T extends Metric & { profit: number }>(items: T[], margin: number) {
  const avg = items.reduce((s, i) => s + i.qty, 0) / (items.length || 1);
  return items.map((i) => ({
    ...i,
    rating:
      i.qty < avg
        ? "Bán chậm"
        : i.revenue > 0 && i.profit / i.revenue >= margin
          ? "Bán chạy, lãi cao"
          : "Bán chạy, lãi thấp",
  }));
}
export async function financials(branchId: string, d: Dashboard) {
  const { from, to } = d;
  const { start, end } = await dayRange(branchId, from, to);
  const where = { branchId, businessDay: { gte: from, lte: to } };
  const [orders, refunds, fees, menu, kept] = await Promise.all([
    prisma.order.findMany({
      where: { branchId, status: "COMPLETED", completedAt: { gte: start, lt: end } },
      select: {
        id: true,
        type: true,
        total: true,
        channelName: true,
        items: {
          where: { parentId: null, status: { notIn: ["CANCELLED", "PENDING_CONFIRM"] } },
          select: {
            id: true,
            productId: true,
            name: true,
            amount: true,
            quantity: true,
            returnedQty: true,
          },
        },
      },
    }),
    prisma.refund.findMany({
      where,
      include: {
        items: true,
        order: {
          select: {
            type: true,
            channelName: true,
            items: { select: { id: true, productId: true } },
          },
        },
      },
    }),
    prisma.appReceivable.findMany({
      where,
      select: { orderId: true, refundId: true, commission: true, fee: true },
    }),
    prisma.product.findMany({
      where: { branchId },
      select: { id: true, category: { select: { name: true } } },
    }),
    // Lúc nhận cọc đã vào quỹ. Chỉ phần giữ lại khi hủy mới là doanh thu.
    prisma.reservationDeposit.aggregate({
      where: { branchId, kind: "KEEP", createdAt: { gte: start, lt: end } },
      _sum: { amount: true },
    }),
  ]);
  const byItem = new Map<string, Metric>(),
    byCategory = new Map<string, Metric>(),
    byChannel = new Map<string, Metric>();
  const categories = new Map(menu.map((m) => [m.id, m.category?.name ?? "Ngoài thực đơn"]));
  const costs = new Map<string, number>();
  for (const m of d.moves)
    if (m.itemId && ["SALE", "REFUND"].includes(m.kind)) {
      const key = m.kind + m.sourceId + m.itemId;
      costs.set(key, (costs.get(key) ?? 0) - m.value);
    }
  let missing = 0;
  function line(id: string | null, name: string, revenue: number, cost: number, qty: number) {
    const category = categories.get(id ?? "") ?? "Ngoài thực đơn";
    group(byItem, id ?? name, name, revenue, cost, qty);
    group(byCategory, category, category, revenue, cost, qty);
  }
  for (const o of orders) {
    const shares = allocate(
      o.total,
      o.items.map((i) => Math.max(i.amount, 0)),
    );
    let cogs = 0;
    o.items.forEach((i, k) => {
      const cost = costs.get("SALE" + o.id + i.id);
      const qty = toMilli(i.quantity) - toMilli(i.returnedQty);
      if (qty && !costs.has("SALE" + o.id + i.id)) missing++;
      line(i.productId, i.name, shares[k], cost ?? 0, qty);
      cogs += cost ?? 0;
    });
    const channel = o.channelName || ORDER_TYPE_LABEL[o.type];
    const fee = fees.find((f) => !f.refundId && f.orderId === o.id);
    group(byChannel, channel, channel, o.total, cogs, 1, fee ? fee.commission + fee.fee : 0);
  }
  for (const r of refunds) {
    let cogs = 0;
    for (const i of r.items) {
      const cost = costs.get("REFUND" + r.id + i.orderItemId) ?? 0;
      const productId = r.order.items.find((l) => l.id === i.orderItemId)?.productId ?? null;
      line(productId, i.name, -i.amount, cost, i.orderItemId ? -toMilli(i.quantity) : 0);
      cogs += cost;
    }
    const channel = r.order.channelName || ORDER_TYPE_LABEL[r.order.type];
    const fee = fees.find((f) => f.refundId === r.id);
    group(byChannel, channel, channel, -r.amount, cogs, 0, fee ? fee.commission + fee.fee : 0);
  }
  const keptDeposits = kept._sum.amount ?? 0;
  if (keptDeposits)
    group(byChannel, "deposit:keep", "Cọc giữ lại khi hủy đặt bàn", keptDeposits, 0, 0);
  const channels = list(byChannel);
  const revenue = channels.reduce((s, c) => s + c.revenue, 0),
    cogs = channels.reduce((s, c) => s + c.cogs, 0),
    app = channels.reduce((s, c) => s + c.fees, 0);
  const waste = -d.moves
    .filter((m) => ["WASTE", "INTERNAL", "CHECK", "CANCEL"].includes(m.kind))
    .reduce((s, m) => s + m.value, 0);
  const categoriesCost = new Map<string, number>();
  for (const e of d.entries)
    if (e.include) categoriesCost.set(e.category, (categoriesCost.get(e.category) ?? 0) + e.amount);
  const other = [...categoriesCost].map(([name, value]) => ({ name, value }));
  const expenses = app + waste - other.reduce((s, i) => s + i.value, 0);
  const margin = revenue > 0 ? (revenue - cogs) / revenue : 0;
  return {
    revenue,
    keptDeposits,
    cogs,
    expenses,
    other,
    app,
    waste,
    profit: revenue - cogs - expenses,
    missing,
    items: rated(list(byItem), margin),
    groups: list(byCategory),
    channels,
  };
}
export type Profit = Awaited<ReturnType<typeof financials>>;

/**
 * Lãi lỗ của nhiều chi nhánh cộng lại. Từng nơi tính bằng `financials` theo giờ cắt ngày của nơi đó rồi mới cộng,
 * nên tổng luôn bằng tổng các nơi. Món, nhóm, kênh trùng tên thì gộp một dòng.
 */
export function mergeFinancials(parts: Part<Profit>[]): Profit {
  const all = parts.map((p) => p.data);
  if (all.length === 1) return all[0];
  const sum = (pick: (p: Profit) => number) => all.reduce((s, p) => s + pick(p), 0);
  const merged = <T extends { name: string; profit: number }>(rows: T[]) =>
    sumBy(rows, (r) => r.name).sort((a, b) => b.profit - a.profit);
  const revenue = sum((p) => p.revenue),
    cogs = sum((p) => p.cogs);
  return {
    revenue,
    keptDeposits: sum((p) => p.keptDeposits),
    cogs,
    expenses: sum((p) => p.expenses),
    other: sumBy(
      all.flatMap((p) => p.other),
      (o) => o.name,
    ),
    app: sum((p) => p.app),
    waste: sum((p) => p.waste),
    profit: sum((p) => p.profit),
    missing: sum((p) => p.missing),
    // Xếp loại lại trên danh sách đã gộp: món bán chậm ở một nơi có thể vẫn bán chạy tính chung
    items: rated(merged(all.flatMap((p) => p.items)), revenue > 0 ? (revenue - cogs) / revenue : 0),
    groups: merged(all.flatMap((p) => p.groups)),
    channels: merged(all.flatMap((p) => p.channels)),
  };
}
