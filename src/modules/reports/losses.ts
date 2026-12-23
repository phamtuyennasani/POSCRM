import "server-only";
import { prisma } from "@/lib/db";
import { formatMoney, formatQty } from "@/lib/format";
import { lineAmount, toMilli } from "@/lib/quantity";
import { PLACE_SELECT, placeLabel, userNames } from "./sales";
import { resolvePeriod } from "./period";
import type { LossGroup, LossLine, LossPart, LossReport } from "./ops-shared";

// Hủy món, giảm giá, hoàn tiền theo kỳ (2.10.2, KE-HOACH 5.8): theo lý do, theo người làm, từng lần.

const NO_REASON = "Không ghi lý do";
const NO_USER = "Không rõ";

/** Một lần hủy, giảm, hoàn kèm mã người làm (hai người trùng tên vẫn tách riêng). */
interface Entry extends LossLine {
  userId: string | null;
  method?: string;
}

function group<T extends { amount: number }>(
  lines: T[],
  key: (l: T) => string,
  name: (l: T) => string = key,
  keepId = false,
): LossGroup[] {
  const rows = new Map<string, LossGroup>();
  for (const l of lines) {
    const g = rows.get(key(l)) ?? {
      ...(keepId && { id: key(l) }),
      name: name(l),
      count: 0,
      amount: 0,
    };
    g.count += 1;
    g.amount += l.amount;
    rows.set(key(l), g);
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount || b.count - a.count);
}

const total = (lines: { amount: number }[]) => lines.reduce((a, l) => a + l.amount, 0);

/** Tổng, theo lý do, theo người làm, các lần làm (mới nhất trước). */
function part(lines: Entry[]): LossPart {
  return {
    count: lines.length,
    amount: total(lines),
    byReason: group(lines, (l) => l.reason),
    byUser: group(
      lines,
      (l) => l.userId ?? "",
      (l) => l.by ?? NO_USER,
      true,
    ),
    lines: lines
      .map((l): LossLine => ({
        at: l.at,
        orderId: l.orderId,
        order: l.order,
        label: l.label,
        what: l.what,
        amount: l.amount,
        reason: l.reason,
        by: l.by,
        approvedBy: l.approvedBy,
        flag: l.flag,
        closed: l.closed,
      }))
      .sort((a, b) => b.at.localeCompare(a.at)),
  };
}

/** Món đã gửi bếp bị hủy trong khoảng thời gian, kể cả hủy theo cả đơn (KE-HOACH 5.8). */
export async function cancelledItems(branchId: string, start: Date, end: Date) {
  const rows = await prisma.orderItem.findMany({
    where: {
      parentId: null,
      status: "CANCELLED",
      sentAt: { not: null },
      cancelledAt: { gte: start, lt: end },
      order: { branchId },
    },
    select: {
      orderId: true,
      name: true,
      unit: true,
      byWeight: true,
      quantity: true,
      returnedQty: true,
      unitPrice: true,
      modifierTotal: true,
      cancelReason: true,
      cancelledBy: true,
      cancelApprovedBy: true,
      cancelledAt: true,
      createdBy: true,
      order: {
        select: {
          ...PLACE_SELECT,
          cancelReason: true,
          firstProvisionalAt: true,
          staffId: true,
          createdBy: true,
          businessDay: true,
        },
      },
    },
    orderBy: { cancelledAt: "desc" },
  });
  return rows.map((c) => {
    const qty = Math.max(0, toMilli(c.quantity) - toMilli(c.returnedQty));
    return {
      ...c,
      at: c.cancelledAt!,
      qty,
      amount: lineAmount(c.unitPrice + c.modifierTotal, qty),
      afterBill: !!c.order.firstProvisionalAt && c.order.firstProvisionalAt < c.cancelledAt!,
      wholeOrder:
        c.order.status === "CANCELLED" &&
        c.order.cancelledAt?.getTime() === c.cancelledAt!.getTime(),
    };
  });
}

/** Món khách trả lại khi kiểm đồ. Người duyệt chỉ có trong nhật ký, ghi cùng giao dịch với lần trả. */
async function returnedItems(branchId: string, start: Date, end: Date) {
  const window = { gte: start, lt: end };
  const rows = await prisma.itemReturn.findMany({
    where: { createdAt: window, order: { branchId } },
    select: {
      itemId: true,
      orderId: true,
      quantity: true,
      reason: true,
      restock: true,
      createdBy: true,
      createdAt: true,
      order: { select: { ...PLACE_SELECT, firstProvisionalAt: true } },
    },
  });
  if (!rows.length) return [];
  const [items, logs] = await Promise.all([
    prisma.orderItem.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.itemId))] } },
      select: { id: true, name: true, unitPrice: true, modifierTotal: true },
    }),
    prisma.auditLog.findMany({
      where: {
        branchId,
        action: "order.item_return",
        approvedByName: { not: null },
        createdAt: window,
      },
      select: { userId: true, entityLabel: true, approvedByName: true, createdAt: true },
    }),
  ]);
  const itemOf = new Map(items.map((i) => [i.id, i]));
  return rows.map((r) => {
    const item = itemOf.get(r.itemId);
    const log = logs.find(
      (l) =>
        l.userId === r.createdBy &&
        l.entityLabel?.endsWith(` · ${item?.name}`) &&
        Math.abs(l.createdAt.getTime() - r.createdAt.getTime()) < 2_000,
    );
    return {
      ...r,
      name: item?.name ?? "Món",
      amount: item ? lineAmount(item.unitPrice + item.modifierTotal, toMilli(r.quantity)) : 0,
      approvedBy: log?.approvedByName ?? null,
      afterBill: !!r.order.firstProvisionalAt && r.order.firstProvisionalAt < r.createdAt,
    };
  });
}

/** Món đã gửi bếp được cân lại nhẹ hơn. Chỉ có trong nhật ký, số tiền giảm ghi sẵn lúc cân. */
async function reweighedItems(branchId: string, start: Date, end: Date) {
  const logs = await prisma.auditLog.findMany({
    where: {
      branchId,
      action: "order.weigh",
      sensitive: true,
      createdAt: { gte: start, lt: end },
    },
  });
  if (!logs.length) return [];
  const orders = await prisma.order.findMany({
    where: { branchId, id: { in: [...new Set(logs.map((l) => l.entityId!))] } },
    select: { ...PLACE_SELECT, id: true, firstProvisionalAt: true },
  });
  const orderOf = new Map(orders.map((o) => [o.id, o]));
  return logs.flatMap((l) => {
    const order = orderOf.get(l.entityId!);
    if (!order) return [];
    const before = l.before as { so_luong: number };
    const after = l.after as { so_luong: number; tien_giam: number };
    return [
      {
        ...l,
        order,
        name: l.entityLabel!.replace(`Đơn ${order.code} · `, ""),
        from: toMilli(before.so_luong),
        to: toMilli(after.so_luong),
        amount: after.tien_giam,
      },
    ];
  });
}

export async function lossReport(branchId: string, raw: unknown): Promise<LossReport> {
  const p = await resolvePeriod(branchId, raw);
  const window = { gte: p.start, lt: p.end };
  const paid = { branchId, status: "COMPLETED" as const, completedAt: window };
  const counted = {
    parentId: null,
    status: { notIn: ["CANCELLED" as const, "PENDING_CONFIRM" as const] },
    order: paid,
  };
  const [
    cancelled,
    returned,
    reweighed,
    cancelledOrders,
    revenue,
    itemDiscounts,
    orderDiscounts,
    priced,
    refunds,
  ] = await Promise.all([
    cancelledItems(branchId, p.start, p.end),
    returnedItems(branchId, p.start, p.end),
    reweighedItems(branchId, p.start, p.end),
    prisma.order.findMany({
      where: { branchId, status: "CANCELLED", cancelledAt: window },
      select: { ...PLACE_SELECT, id: true, cancelReason: true, cancelledBy: true },
      orderBy: { cancelledAt: "desc" },
    }),
    prisma.order.aggregate({ where: paid, _sum: { total: true } }),
    prisma.orderItem.findMany({
      where: { ...counted, discount: { gt: 0 } },
      select: {
        orderId: true,
        name: true,
        quantity: true,
        returnedQty: true,
        discount: true,
        discountRate: true,
        discountReason: true,
        discountBy: true,
        discountApprovedBy: true,
        order: { select: PLACE_SELECT },
      },
    }),
    prisma.orderDiscount.findMany({
      where: { order: { ...paid, orderDiscount: { gt: 0 } } },
      select: {
        orderId: true,
        type: true,
        value: true,
        reason: true,
        createdBy: true,
        approvedBy: true,
        order: { select: { ...PLACE_SELECT, orderDiscount: true } },
      },
    }),
    prisma.orderItem.findMany({
      where: { ...counted, originalPrice: { not: null } },
      select: {
        orderId: true,
        name: true,
        quantity: true,
        returnedQty: true,
        unitPrice: true,
        originalPrice: true,
        priceReason: true,
        order: { select: PLACE_SELECT },
      },
    }),
    prisma.refund.findMany({
      where: { branchId, businessDay: { gte: p.from, lte: p.to } },
      select: {
        orderId: true,
        code: true,
        kind: true,
        methodName: true,
        amount: true,
        full: true,
        reason: true,
        createdBy: true,
        approvedBy: true,
        createdAt: true,
        order: { select: PLACE_SELECT },
      },
    }),
  ]);

  // Người sửa giá chỉ có trong nhật ký: lấy lần sửa gần nhất của món đó trong đơn
  const edits = priced.length
    ? await prisma.auditLog.findMany({
        where: {
          branchId,
          entityType: "order",
          entityId: { in: [...new Set(priced.map((x) => x.orderId))] },
          action: "order.price_edit",
        },
        select: {
          entityId: true,
          entityLabel: true,
          userId: true,
          userName: true,
          approvedByName: true,
        },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const editOf = new Map(edits.map((e) => [`${e.entityId}\u0000${e.entityLabel}`, e]));

  const who = await userNames([
    ...cancelled.flatMap((c) => [c.cancelledBy, c.cancelApprovedBy]),
    ...returned.map((r) => r.createdBy),
    ...cancelledOrders.map((o) => o.cancelledBy),
    ...itemDiscounts.flatMap((d) => [d.discountBy, d.discountApprovedBy]),
    ...orderDiscounts.flatMap((d) => [d.createdBy, d.approvedBy]),
    ...refunds.flatMap((r) => [r.createdBy, r.approvedBy]),
  ]);
  const name = (id: string | null) => (id ? (who.get(id) ?? null) : null);
  const reasonOf = (r: string | null) => r?.trim() || NO_REASON;
  const rate = (bp: number) => `${(bp / 100).toLocaleString("vi-VN")}%`;

  const cancelLines: Entry[] = cancelled.map((c) => ({
    at: c.at.toISOString(),
    orderId: c.orderId,
    order: c.order.code,
    label: placeLabel(c.order),
    what: `${formatQty(c.qty)}${c.byWeight ? ` ${c.unit}` : ""} ${c.name}`,
    amount: c.amount,
    reason: reasonOf(c.cancelReason),
    by: name(c.cancelledBy),
    userId: c.cancelledBy,
    approvedBy: name(c.cancelApprovedBy),
    flag: c.afterBill ? "sau tạm tính" : c.wholeOrder ? "hủy cả đơn" : null,
    closed: c.order.status === "COMPLETED" || c.order.status === "CANCELLED",
  }));
  const returnLines: Entry[] = returned.map((r) => ({
    at: r.createdAt.toISOString(),
    orderId: r.orderId,
    order: r.order.code,
    label: placeLabel(r.order),
    what: `${formatQty(toMilli(r.quantity))} ${r.name} · ${r.restock ? "nhập lại kho" : "hao hụt"}`,
    amount: r.amount,
    reason: reasonOf(r.reason),
    by: name(r.createdBy),
    userId: r.createdBy,
    approvedBy: r.approvedBy,
    flag: r.afterBill ? "sau tạm tính" : null,
    closed: r.order.status === "COMPLETED" || r.order.status === "CANCELLED",
  }));
  const reweighLines: Entry[] = reweighed.map((r) => ({
    at: r.createdAt.toISOString(),
    orderId: r.order.id,
    order: r.order.code,
    label: placeLabel(r.order),
    what: `${r.name} · cân lại ${formatQty(r.from)} → ${formatQty(r.to)}`,
    amount: r.amount,
    reason: reasonOf(r.reason),
    by: r.userName,
    userId: r.userId,
    approvedBy: r.approvedByName,
    flag:
      r.order.firstProvisionalAt && r.order.firstProvisionalAt < r.createdAt
        ? "sau tạm tính"
        : null,
    closed: r.order.status === "COMPLETED" || r.order.status === "CANCELLED",
  }));
  const discountLines: Entry[] = [
    ...itemDiscounts.map((d) => ({
      at: d.order.completedAt!.toISOString(),
      orderId: d.orderId,
      order: d.order.code,
      label: placeLabel(d.order),
      what: `${formatQty(toMilli(d.quantity) - toMilli(d.returnedQty))} ${d.name}${
        d.discountRate ? ` · ${rate(d.discountRate)}` : ""
      }`,
      amount: d.discount,
      reason: reasonOf(d.discountReason),
      by: name(d.discountBy),
      userId: d.discountBy,
      approvedBy: name(d.discountApprovedBy),
      flag: null,
      closed: true,
    })),
    ...orderDiscounts.map((d) => ({
      at: d.order.completedAt!.toISOString(),
      orderId: d.orderId,
      order: d.order.code,
      label: placeLabel(d.order),
      what: `Cả đơn${d.type === "PERCENT" ? ` · ${rate(d.value)}` : ""}`,
      amount: d.order.orderDiscount,
      reason: reasonOf(d.reason),
      by: name(d.createdBy),
      userId: d.createdBy,
      approvedBy: name(d.approvedBy),
      flag: "cả đơn",
      closed: true,
    })),
  ];
  const priceLines: Entry[] = priced.flatMap((x) => {
    const qty = toMilli(x.quantity) - toMilli(x.returnedQty);
    const diff = x.originalPrice! - x.unitPrice;
    if (!diff || qty <= 0) return [];
    const edit = editOf.get(`${x.orderId}\u0000Đơn ${x.order.code} · ${x.name}`);
    return [
      {
        at: x.order.completedAt!.toISOString(),
        orderId: x.orderId,
        order: x.order.code,
        label: placeLabel(x.order),
        what: `${formatQty(qty)} ${x.name} · ${formatMoney(x.originalPrice!)} → ${formatMoney(x.unitPrice)}`,
        amount: diff > 0 ? lineAmount(diff, qty) : -lineAmount(-diff, qty),
        reason: reasonOf(x.priceReason),
        by: edit?.userName ?? null,
        userId: edit?.userId ?? null,
        approvedBy: edit?.approvedByName ?? null,
        flag: null,
        closed: true,
      },
    ];
  });
  const refundLines: Entry[] = refunds.map((r) => ({
    at: r.createdAt.toISOString(),
    orderId: r.orderId,
    order: r.order.code,
    label: placeLabel(r.order),
    what: `${r.code} · ${r.methodName}`,
    amount: r.amount,
    reason: reasonOf(r.reason),
    by: name(r.createdBy),
    userId: r.createdBy,
    approvedBy: name(r.approvedBy),
    flag: r.full ? "hoàn hết" : null,
    closed: true,
    method: r.methodName,
  }));

  return {
    from: p.from,
    to: p.to,
    today: p.today,
    generatedAt: new Date().toISOString(),
    revenue: revenue._sum.total ?? 0,
    cancels: {
      ...part(cancelLines),
      afterProvisional: cancelLines.filter((l) => l.flag === "sau tạm tính").length,
    },
    cancelledOrders: cancelledOrders.map((o) => ({
      at: o.cancelledAt!.toISOString(),
      orderId: o.id,
      order: o.code,
      label: placeLabel(o),
      what: "Cả đơn",
      amount: total(cancelled.filter((c) => c.orderId === o.id && c.wholeOrder)),
      reason: reasonOf(o.cancelReason),
      by: name(o.cancelledBy),
      approvedBy: null,
      flag: null,
      closed: true,
    })),
    returns: part([...returnLines, ...reweighLines]),
    discounts: {
      ...part(discountLines),
      items: total(itemDiscounts.map((d) => ({ amount: d.discount }))),
      orders: total(orderDiscounts.map((d) => ({ amount: d.order.orderDiscount }))),
    },
    prices: part(priceLines),
    refunds: {
      ...part(refundLines),
      byMethod: group(refundLines, (l) => l.method ?? ""),
    },
  };
}
