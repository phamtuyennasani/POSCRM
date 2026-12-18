import "server-only";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { businessDay, businessDayRange } from "@/lib/business-day";
import { lineAmount, toMilli } from "@/lib/quantity";
import { formatDayKey, formatWeekdayDate } from "@/lib/format";
import { getSettings } from "@/modules/settings/settings";
import { computeSummary, getShift } from "@/modules/shifts/shifts";
import { shiftName, type ShiftSummary } from "@/modules/shifts/shared";
import { appOrderName, ORDER_NAME_SELECT, type OrderNameParts } from "@/modules/orders/label";
import {
  ORDER_TYPE_LABEL,
  type CancelLine,
  type MethodTotal,
  type ReportItem,
  type SalesReport,
} from "./shared";

// Số liệu bán hàng (1B.5.2, 1B.5.3, KE-HOACH 5.8). Hóa đơn = đơn đã thu đủ tiền, thuộc ngày bán
// hàng lúc thu đủ. Doanh thu, theo hình thức, hàng hóa đều lấy từ cùng tập hóa đơn nên khớp nhau.

const KIND_ORDER = ["CASH", "BANK", "CARD", "APP"];
const kindRank = (k: string) => {
  const i = KIND_ORDER.indexOf(k);
  return i < 0 ? 99 : i;
};

export async function userNames(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: list } },
    select: { id: true, displayName: true },
  });
  return new Map(users.map((u) => [u.id, u.displayName]));
}

/** Nhãn đơn cho người đọc: "Bàn 3 + Bàn 4", "Mang về #12", "GrabFood · GF-123", hoặc mã đơn. */
export function orderLabel(o: OrderNameParts & { tables: { table: { name: string } }[] }) {
  if (o.tables.length) return [...new Set(o.tables.map((t) => t.table.name))].join(" + ");
  const app = appOrderName(o);
  if (app) return app;
  if (o.type === "TAKEAWAY") return o.queueNumber ? `Mang về #${o.queueNumber}` : "Mang về";
  return ORDER_TYPE_LABEL[o.type] ?? o.code;
}

/** Cột cần đọc để gọi tên đơn theo các bàn lúc đóng đơn. Bàn đầu tiên là bàn chính. */
export const PLACE_SELECT = {
  ...ORDER_NAME_SELECT,
  status: true,
  completedAt: true,
  cancelledAt: true,
  tables: {
    select: {
      releasedAt: true,
      table: { select: { id: true, name: true, area: { select: { id: true, name: true } } } },
    },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.OrderSelect;

/** Các bàn của đơn: đơn đang mở lấy bàn chưa trả, đơn đã đóng lấy bàn trả cùng lúc đóng đơn. */
export function closingSeats<T extends { releasedAt: Date | null }>(o: {
  completedAt: Date | null;
  cancelledAt: Date | null;
  tables: T[];
}): T[] {
  const closedAt = (o.completedAt ?? o.cancelledAt)?.getTime();
  return o.tables.filter((t) =>
    closedAt == null ? !t.releasedAt : t.releasedAt?.getTime() === closedAt,
  );
}

/** Tên đơn theo bàn lúc đóng: đơn đã chuyển bàn chỉ ghi bàn cuối. */
export function placeLabel(o: Prisma.OrderGetPayload<{ select: typeof PLACE_SELECT }>) {
  return orderLabel({ ...o, tables: closingSeats(o) });
}

/** Khóa gộp theo kênh: mỗi app một khóa, còn lại theo loại đơn. */
export const channelKey = (o: { type: string; channelName: string | null }) =>
  o.channelName ? `APP:${o.channelName}` : o.type;

interface BuildInput {
  kind: SalesReport["kind"];
  title: string;
  day: string | null;
  start: Date;
  end: Date; // mốc cuối (không gồm) để tính hủy món, đơn hủy
  receipts: Prisma.OrderWhereInput;
  vouchers: Prisma.CashTransactionWhereInput;
  /** Phiếu hoàn tiền tính theo ngày bán hàng, ca lúc lập phiếu (2.2, KE-HOACH 5.4) */
  refunds: Prisma.RefundWhereInput;
}

async function build(branchId: string, input: BuildInput): Promise<SalesReport> {
  const s = await getSettings(branchId);
  const now = new Date();
  const orders = await prisma.order.findMany({
    where: { branchId, status: "COMPLETED", ...input.receipts },
    select: {
      id: true,
      type: true,
      total: true,
      itemsTotal: true,
      orderDiscount: true,
      surchargeTotal: true,
      taxTotal: true,
      taxAdded: true,
      rounding: true,
      guestCount: true,
      channelName: true,
    },
  });
  const ids = orders.map((o) => o.id);
  const [lines, payments] = ids.length
    ? await Promise.all([
        prisma.orderItem.findMany({
          where: {
            orderId: { in: ids },
            parentId: null,
            status: { notIn: ["CANCELLED", "PENDING_CONFIRM"] },
          },
          select: {
            name: true,
            unit: true,
            byWeight: true,
            quantity: true,
            returnedQty: true,
            amount: true,
            discount: true,
          },
        }),
        prisma.payment.findMany({
          where: { orderId: { in: ids }, voidedAt: null },
          select: { kind: true, methodName: true, amount: true },
        }),
      ])
    : [[], []];

  // Hàng hóa bán ra: gộp theo tên đã chụp lúc gọi (tên món, cỡ) và đơn vị
  const items = new Map<string, ReportItem>();
  const itemOf = (name: string, unit: string, byWeight: boolean) => {
    const key = `${name}\u0000${unit}\u0000${byWeight ? 1 : 0}`;
    let it = items.get(key);
    if (!it) {
      it = { name, unit, byWeight, qty: 0, amount: 0, cancelledQty: 0, cancelledAmount: 0 };
      items.set(key, it);
    }
    return it;
  };
  let itemDiscount = 0;
  let discountCount = 0;
  for (const l of lines) {
    const it = itemOf(l.name, l.unit, l.byWeight);
    it.qty += Math.max(0, toMilli(l.quantity) - toMilli(l.returnedQty));
    it.amount += l.amount;
    itemDiscount += l.discount;
    if (l.discount > 0) discountCount += 1;
  }

  const methods = new Map<string, MethodTotal>();
  for (const p of payments) {
    const key = `${p.kind}:${p.methodName}`;
    const m = methods.get(key) ?? { kind: p.kind, name: p.methodName, amount: 0, count: 0 };
    m.amount += p.amount;
    m.count += 1;
    methods.set(key, m);
  }
  const types = new Map<string, { type: string; label: string; amount: number; count: number }>();
  for (const o of orders) {
    // Đơn từ app tính riêng từng app (2.7)
    const key = channelKey(o);
    const t = types.get(key) ?? {
      type: key,
      label: o.channelName ?? ORDER_TYPE_LABEL[o.type] ?? o.type,
      amount: 0,
      count: 0,
    };
    t.amount += o.total;
    t.count += 1;
    types.set(key, t);
    if (o.orderDiscount > 0) discountCount += 1;
  }

  // Hủy món: món đã gửi bếp bị hủy trong kỳ, kể cả hủy theo cả đơn (KE-HOACH 5.8)
  const window = { gte: input.start, lt: input.end };
  const cancelled = await prisma.orderItem.findMany({
    where: {
      parentId: null,
      status: "CANCELLED",
      sentAt: { not: null },
      cancelledAt: window,
      order: { branchId },
    },
    select: {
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
      order: { select: { ...PLACE_SELECT, firstProvisionalAt: true } },
    },
    orderBy: { cancelledAt: "asc" },
  });
  const cancelledOrders = await prisma.order.findMany({
    where: { branchId, status: "CANCELLED", cancelledAt: window },
    select: { ...PLACE_SELECT, cancelReason: true, cancelledBy: true },
    orderBy: { cancelledAt: "asc" },
  });
  const voucherRows = await prisma.cashTransaction.findMany({
    where: { branchId, voidedAt: null, ...input.vouchers },
    orderBy: { createdAt: "asc" },
  });
  const refundRows = await prisma.refund.findMany({
    where: { branchId, ...input.refunds },
    select: {
      code: true,
      kind: true,
      methodName: true,
      amount: true,
      reason: true,
      createdBy: true,
      createdAt: true,
      order: { select: { code: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const who = await userNames([
    ...cancelled.flatMap((c) => [c.cancelledBy, c.cancelApprovedBy]),
    ...cancelledOrders.map((o) => o.cancelledBy),
    ...voucherRows.map((v) => v.createdBy),
    ...refundRows.map((r) => r.createdBy),
  ]);
  const refundMethods = new Map<string, MethodTotal>();
  for (const r of refundRows) {
    const key = `${r.kind}:${r.methodName}`;
    const m = refundMethods.get(key) ?? { kind: r.kind, name: r.methodName, amount: 0, count: 0 };
    m.amount += r.amount;
    m.count += 1;
    refundMethods.set(key, m);
  }
  const refunded = refundRows.reduce((a, r) => a + r.amount, 0);

  const reasons = new Map<string, { reason: string; count: number; amount: number }>();
  const cancelLines: CancelLine[] = cancelled.map((c) => {
    const qty = Math.max(0, toMilli(c.quantity) - toMilli(c.returnedQty));
    const amount = lineAmount(c.unitPrice + c.modifierTotal, qty);
    const reason = c.cancelReason?.trim() || "Không ghi lý do";
    const r = reasons.get(reason) ?? { reason, count: 0, amount: 0 };
    r.count += 1;
    r.amount += amount;
    reasons.set(reason, r);
    const it = itemOf(c.name, c.unit, c.byWeight);
    it.cancelledQty += qty;
    it.cancelledAmount += amount;
    return {
      at: c.cancelledAt!.toISOString(),
      order: c.order.code,
      label: placeLabel(c.order),
      name: c.name,
      qty,
      amount,
      reason,
      by: c.cancelledBy ? (who.get(c.cancelledBy) ?? null) : null,
      approvedBy: c.cancelApprovedBy ? (who.get(c.cancelApprovedBy) ?? null) : null,
      // So với lần in đầu tiên: hủy món rồi in lại tạm tính vẫn phải thấy (2.10.3)
      afterProvisional: !!(
        c.order.firstProvisionalAt && c.order.firstProvisionalAt < c.cancelledAt!
      ),
    };
  });

  const sum = <K extends keyof (typeof orders)[number]>(k: K) =>
    orders.reduce((a, o) => a + (o[k] as number), 0);
  const itemsTotal = sum("itemsTotal");
  const revenue = sum("total");
  const vouchers = voucherRows.map((v) => ({
    code: v.code,
    kind: v.kind as "IN" | "OUT",
    category: v.category,
    amount: v.amount,
    person: v.person,
    note: v.note,
    at: v.createdAt.toISOString(),
    by: who.get(v.createdBy) ?? "",
  }));

  // Đơn đang mở lúc xem: chỉ khi kỳ báo cáo gồm lúc này
  let open: SalesReport["open"] = null;
  if (input.start <= now && now < input.end) {
    const rows = await prisma.order.findMany({
      where: { branchId, status: "OPEN" },
      select: { guestCount: true, total: true, paidTotal: true },
    });
    open = {
      orders: rows.length,
      guests: rows.reduce((a, o) => a + o.guestCount, 0),
      amount: rows.reduce((a, o) => a + o.total, 0),
      paid: rows.reduce((a, o) => a + o.paidTotal, 0),
    };
  }

  return {
    kind: input.kind,
    title: input.title,
    day: input.day,
    from: input.start.toISOString(),
    to: input.end.toISOString(),
    generatedAt: now.toISOString(),
    cutoff: s["day.cutoff"],
    receipts: orders.length,
    guests: sum("guestCount"),
    revenue,
    netRevenue: revenue - refunded,
    gross: itemsTotal + itemDiscount,
    itemDiscount,
    orderDiscount: sum("orderDiscount"),
    surcharge: sum("surchargeTotal"),
    taxTotal: sum("taxTotal"),
    taxAdded: sum("taxAdded"),
    rounding: sum("rounding"),
    discountCount,
    byMethod: [...methods.values()].sort((a, b) => kindRank(a.kind) - kindRank(b.kind)),
    byType: [...types.values()].sort((a, b) => b.amount - a.amount),
    items: [...items.values()]
      .filter((i) => i.qty > 0 || i.cancelledQty > 0)
      .sort((a, b) => b.amount - a.amount || b.qty - a.qty || a.name.localeCompare(b.name, "vi")),
    cancels: {
      count: cancelLines.length,
      amount: cancelLines.reduce((a, c) => a + c.amount, 0),
      afterProvisional: cancelLines.filter((c) => c.afterProvisional).length,
      byReason: [...reasons.values()].sort((a, b) => b.count - a.count || b.amount - a.amount),
      lines: cancelLines,
    },
    cancelledOrders: cancelledOrders.map((o) => ({
      code: o.code,
      label: placeLabel(o),
      reason: o.cancelReason,
      at: o.cancelledAt!.toISOString(),
      by: o.cancelledBy ? (who.get(o.cancelledBy) ?? null) : null,
    })),
    refunds: {
      count: refundRows.length,
      amount: refunded,
      byMethod: [...refundMethods.values()].sort((a, b) => kindRank(a.kind) - kindRank(b.kind)),
      list: refundRows.map((r) => ({
        code: r.code,
        order: r.order.code,
        at: r.createdAt.toISOString(),
        by: who.get(r.createdBy) ?? "",
        method: r.methodName,
        amount: r.amount,
        reason: r.reason,
      })),
    },
    vouchers: {
      in: vouchers.filter((v) => v.kind === "IN").reduce((a, v) => a + v.amount, 0),
      out: vouchers.filter((v) => v.kind === "OUT").reduce((a, v) => a + v.amount, 0),
      list: vouchers,
    },
    shifts: [],
    cash: null,
    open,
  };
}

/** Ngày bán hàng hiện tại theo giờ cắt ngày của quán. */
export async function today(branchId: string) {
  const s = await getSettings(branchId);
  return businessDay(new Date(), s["day.cutoff"], s["day.timezone"]);
}

export async function dayRange(branchId: string, from: string, to = from) {
  const s = await getSettings(branchId);
  return {
    start: businessDayRange(from, s["day.cutoff"], s["day.timezone"]).start,
    end: businessDayRange(to, s["day.cutoff"], s["day.timezone"]).end,
  };
}

/** Báo cáo cuối ngày (1B.5.3): hóa đơn thu đủ trong ngày bán hàng, các ca của ngày, thu chi. */
export async function dayReport(branchId: string, day: string): Promise<SalesReport> {
  const { start, end } = await dayRange(branchId, day);
  const weekday = formatWeekdayDate(start).split(", ")[0];
  const report = await build(branchId, {
    kind: "day",
    title: `Ngày bán hàng ${formatDayKey(day)} · ${weekday}`,
    day,
    start,
    end,
    receipts: { completedAt: { gte: start, lt: end } },
    vouchers: { businessDay: day },
    refunds: { businessDay: day },
  });
  const shifts = await prisma.shift.findMany({
    where: { branchId, businessDay: day },
    orderBy: { openedAt: "asc" },
  });
  if (shifts.length) {
    const who = await userNames(shifts.flatMap((r) => [r.openedBy, r.closedBy]));
    const totals = await prisma.order.groupBy({
      by: ["shiftId"],
      where: { branchId, status: "COMPLETED", shiftId: { in: shifts.map((r) => r.id) } },
      _sum: { total: true },
      _count: { _all: true },
    });
    for (const r of shifts) {
      const t = totals.find((x) => x.shiftId === r.id);
      const summary =
        r.status === "CLOSED" && r.summary
          ? (r.summary as unknown as ShiftSummary)
          : await computeSummary(prisma, branchId, r);
      report.shifts.push({
        id: r.id,
        name: shiftName(r.dayIndex, r.businessDay),
        status: r.status,
        openedBy: who.get(r.openedBy) ?? "",
        closedBy: r.closedBy ? (who.get(r.closedBy) ?? "") : null,
        openedAt: r.openedAt.toISOString(),
        closedAt: r.closedAt?.toISOString() ?? null,
        receipts: t?._count._all ?? 0,
        revenue: t?._sum.total ?? 0,
        expectedCash: summary.expectedCash,
        countedCash: r.countedCash,
        difference: r.difference,
      });
    }
  }
  return report;
}

/** Báo cáo ca (1B.5.2): hóa đơn thu đủ trong ca, tiền mặt trong két, hủy món trong giờ ca. */
export async function shiftReport(
  branchId: string,
  shiftId: string,
  onlyUser?: string,
): Promise<SalesReport> {
  const v = await getShift(branchId, shiftId, onlyUser);
  const start = new Date(v.openedAt);
  const end = v.closedAt ? new Date(v.closedAt) : new Date(Date.now() + 1000);
  const report = await build(branchId, {
    kind: "shift",
    title: `${v.name} · ${v.openedBy}${v.status === "OPEN" ? " · đang mở" : ""}`,
    day: v.businessDay,
    start,
    end,
    receipts: { shiftId },
    vouchers: { shiftId },
    refunds: { shiftId },
  });
  const sm = v.summary;
  report.cash = {
    openingCash: sm.openingCash,
    cashSales: sm.cashSales,
    cashVoids: sm.cashVoids,
    cashRefunds: sm.cashRefunds ?? 0,
    cashIn: sm.cashIn,
    cashOut: sm.cashOut,
    expectedCash: sm.expectedCash,
    countedCash: v.countedCash,
    difference: v.difference,
    diffReason: v.diffReason,
  };
  report.shifts = [
    {
      id: v.id,
      name: v.name,
      status: v.status,
      openedBy: v.openedBy,
      closedBy: v.closedBy,
      openedAt: v.openedAt,
      closedAt: v.closedAt,
      receipts: report.receipts,
      revenue: report.revenue,
      expectedCash: sm.expectedCash,
      countedCash: v.countedCash,
      difference: v.difference,
    },
  ];
  return report;
}

/** Số liệu nhiều ngày bán hàng liền nhau (trang Tổng quan). */
export async function rangeReport(branchId: string, from: string, to: string) {
  const { start, end } = await dayRange(branchId, from, to);
  return build(branchId, {
    kind: "range",
    title: from === to ? formatDayKey(from) : `${formatDayKey(from)} – ${formatDayKey(to)}`,
    day: from === to ? from : null,
    start,
    end,
    receipts: { completedAt: { gte: start, lt: end } },
    vouchers: { businessDay: { gte: from, lte: to } },
    refunds: { businessDay: { gte: from, lte: to } },
  });
}
