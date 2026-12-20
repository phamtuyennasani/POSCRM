import { quoteTime, second } from "@/modules/extensions/time";
import type { BillData } from "@/modules/printing/docs";
import type { OrderView } from "./queries";
import { adjustmentText } from "./adjustment-text";
import { appOrderName } from "./label";

// Dữ liệu in tạm tính, hóa đơn từ đơn đang xem (1B.2.8, dùng ở 1B.3.2 và 1B.3.13).
// Mọi số tiền lấy từ getOrder, tức là từ hàm tính tiền duy nhất, nên bản in khớp màn hình (T1B.20).

export function billDataFromView(
  o: OrderView,
  opts: { cashier?: string | null; at?: string } = {},
): BillData {
  const counted = o.items.filter((i) => i.status !== "CANCELLED" && i.status !== "PENDING_CONFIRM");
  return {
    code: o.code,
    tables: o.tables.map((t) => t.name).join(" + "),
    queueNumber: o.queueNumber,
    app: appOrderName(o),
    guestCount: o.guestCount,
    cashier: opts.cashier ?? o.staff,
    at: opts.at ?? new Date().toISOString(),
    lines: counted.map((i) => ({
      name: i.name,
      subtitle: i.subtitle,
      quantity: i.quantity - i.returnedQty,
      unit: i.unit,
      unitPrice: i.unitPrice + i.modifierTotal,
      amount: i.amount,
      discount: i.discount || undefined,
      taxRateBp: i.taxRateBp,
      modifiers: i.modifiers.map((m) => ({ name: m.name, quantity: m.quantity })),
      timeLines: i.timer
        ? groupTime(quoteTime(i.timer.policy, i.timer.spans, second(new Date())).segments).map(
            (s) => ({
              label:
                (i.timer!.policy.free ? "Giờ vượt " : "Tiền giờ ") +
                duration(s.billedSeconds) +
                " · " +
                s.hourly.toLocaleString("vi-VN") +
                "/h",
              amount: s.amount,
            }),
          )
        : undefined,
      children: i.buffet ? [] : i.children.map((c) => ({ name: c.name, quantity: c.quantity })),
      note: i.note,
    })),
    itemsTotal: o.totals.itemsTotal,
    orderDiscount: o.totals.orderDiscount,
    orderDiscountLabel: o.benefits?.total
      ? "Giảm giá và ưu đãi"
      : o.discount
        ? `Giảm giá${o.discount.type === "PERCENT" ? ` ${adjustmentText("PERCENT", o.discount.value)}` : ""}`
        : null,
    surcharges: o.surcharges
      .filter((s) => s.active && s.amount)
      .map((s) => ({ name: s.name, amount: s.amount })),
    taxAdded: o.totals.taxAdded,
    rounding: o.totals.rounding,
    total: o.totals.total,
    paidTotal: o.depositInfo.paidOther,
    deposit: o.depositInfo.received,
    depositRefund: o.depositInfo.excess,
    taxBuckets: o.totals.taxBuckets,
    tax: o.totals.tax,
  };
}

function groupTime(parts: { hourly: number; billedSeconds: number; amount: number }[]) {
  const groups = new Map<number, (typeof parts)[number]>();
  for (const p of parts) {
    if (!p.billedSeconds) continue;
    const r = groups.get(p.hourly) ?? { hourly: p.hourly, billedSeconds: 0, amount: 0 };
    r.amount += p.amount;
    r.billedSeconds += p.billedSeconds;
    groups.set(p.hourly, r);
  }
  return [...groups.values()];
}
function duration(s: number) {
  return Math.floor(s / 60) + " phút" + (s % 60 ? " " + (s % 60) + " giây" : "");
}
