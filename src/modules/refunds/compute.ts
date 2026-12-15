// Tính tiền hoàn (2.2.2, KE-HOACH 5.4 "Quy tắc hoàn tiền"). Hàm thuần, dùng chung máy chủ và màn
// hình: số tiền hoàn do phần mềm tính theo tiền khách thực trả của từng món, không gõ tay.
import { allocate, mulRatio, type Money } from "@/lib/money";
import type { Milli } from "@/lib/quantity";

export class RefundError extends Error {}

/** Một món của hóa đơn có thể hoàn. */
export interface RefundBasisLine {
  id: string; // dòng món của đơn
  name: string;
  unit: string;
  byWeight: boolean;
  soldQty: Milli; // số lượng tính tiền (đã trừ trả lại khi kiểm đồ)
  refundedQty: Milli; // đã hoàn ở các phiếu trước
  payable: Money; // tiền khách thực trả cho cả dòng
  taxRateBp: number | null;
}

export interface RefundBasisSurcharge {
  id: string; // khoản thu khác của đơn
  name: string;
  payable: Money;
  taxRateBp: number | null;
  refunded: boolean;
}

export interface RefundBasis {
  total: Money; // số khách đã trả cho hóa đơn
  refundedTotal: Money; // đã hoàn ở các phiếu trước
  lines: RefundBasisLine[];
  surcharges: RefundBasisSurcharge[];
}

export interface RefundSelection {
  lines: { id: string; quantity: Milli }[];
  surchargeIds: string[];
}

export interface RefundCalcItem {
  kind: "ITEM" | "SURCHARGE" | "ROUNDING";
  id: string | null;
  name: string;
  unit: string;
  quantity: Milli;
  amount: Money;
  taxRateBp: number | null;
}

export interface RefundCalc {
  items: RefundCalcItem[];
  amount: Money;
  /** Sau phiếu này hóa đơn đã hoàn hết */
  full: boolean;
  /** Phiếu này hoàn toàn bộ hóa đơn ngay lần đầu (hóa đơn điện tử thì hủy) */
  wholeInvoice: boolean;
}

/** Dữ liệu đầu vào lấy từ hàm tính tiền của đơn (mục 5.3). */
export interface PricedOrder {
  items: {
    id: string;
    amount: Money;
    taxRateBp: number | null;
    children?: { amount: Money; taxRateBp: number | null }[];
  }[];
  discountShares: { rateBp: number | null; amount: Money }[];
  surcharges: { id?: string; amount: Money; taxRateBp: number | null }[];
  taxBuckets: { rateBp: number | null; tax: Money }[];
  /** Thuế cộng thêm vào giá (khấu trừ, giá chưa gồm thuế) */
  taxAdded: boolean;
}

/**
 * Tiền khách thực trả cho từng món và từng khoản thu khác: thành tiền dòng, trừ phần giảm giá cả
 * đơn chia theo tỷ lệ tiền trong mức thuế (như hàm tính tiền), cộng phần thuế nếu thuế cộng thêm.
 * Tổng các phần bằng tổng đơn trừ tiền làm tròn.
 */
export function payables(o: PricedOrder): {
  items: Map<string, Money>;
  surcharges: Map<string, Money>;
} {
  type Entry = { owner: string; surcharge: boolean; amount: Money; rateBp: number | null };
  const entries: Entry[] = [];
  for (const i of o.items) {
    entries.push({ owner: i.id, surcharge: false, amount: i.amount, rateBp: i.taxRateBp });
    for (const c of i.children ?? [])
      if (c.amount !== 0)
        entries.push({ owner: i.id, surcharge: false, amount: c.amount, rateBp: c.taxRateBp });
  }
  for (const d of o.discountShares) {
    const inBucket = entries.filter((e) => !e.surcharge && e.rateBp === d.rateBp && e.amount > 0);
    const shares = allocate(
      d.amount,
      inBucket.map((e) => e.amount),
    );
    inBucket.forEach((e, k) => (e.amount -= shares[k]));
  }
  o.surcharges.forEach((s, k) => {
    if (s.amount !== 0)
      entries.push({
        owner: s.id ?? `surcharge-${k}`,
        surcharge: true,
        amount: s.amount,
        rateBp: s.taxRateBp,
      });
  });
  if (o.taxAdded) {
    for (const b of o.taxBuckets) {
      if (!b.tax) continue;
      const inBucket = entries.filter((e) => e.rateBp === b.rateBp && e.amount > 0);
      const shares = allocate(
        b.tax,
        inBucket.map((e) => e.amount),
      );
      inBucket.forEach((e, k) => (e.amount += shares[k]));
    }
  }
  const items = new Map<string, Money>();
  const surcharges = new Map<string, Money>();
  for (const e of entries) {
    const m = e.surcharge ? surcharges : items;
    m.set(e.owner, (m.get(e.owner) ?? 0) + e.amount);
  }
  return { items, surcharges };
}

/** Tiền của `qty` phần nghìn đầu tiên trong `sold` của một dòng: cộng dồn nên hoàn nhiều lần vẫn khớp. */
const upTo = (payable: Money, qty: Milli, sold: Milli) =>
  qty >= sold ? payable : mulRatio(payable, qty, sold);

/** Tính phiếu hoàn cho lựa chọn món, khoản thu khác. Lựa chọn sai thì báo lỗi rõ cho người dùng. */
export function calcRefund(basis: RefundBasis, sel: RefundSelection): RefundCalc {
  const items: RefundCalcItem[] = [];
  const picked = new Map<string, Milli>();
  for (const s of sel.lines) {
    if (s.quantity <= 0) continue;
    const l = basis.lines.find((x) => x.id === s.id);
    if (!l) throw new RefundError("Món đã chọn không thuộc hóa đơn này");
    if (picked.has(l.id)) throw new RefundError(`Món ${l.name} chọn hai lần`);
    const left = l.soldQty - l.refundedQty;
    if (s.quantity > left)
      throw new RefundError(
        left > 0
          ? `${l.name} chỉ còn hoàn được ${left / 1000} ${l.unit}`.trim()
          : `${l.name} đã hoàn hết`,
      );
    picked.set(l.id, s.quantity);
    const amount =
      upTo(l.payable, l.refundedQty + s.quantity, l.soldQty) -
      upTo(l.payable, l.refundedQty, l.soldQty);
    items.push({
      kind: "ITEM",
      id: l.id,
      name: l.name,
      unit: l.unit,
      quantity: s.quantity,
      amount,
      taxRateBp: l.taxRateBp,
    });
  }
  const pickedSurcharges = new Set<string>();
  for (const id of sel.surchargeIds) {
    const s = basis.surcharges.find((x) => x.id === id);
    if (!s) throw new RefundError("Khoản thu khác đã chọn không thuộc hóa đơn này");
    if (s.refunded) throw new RefundError(`${s.name} đã hoàn rồi`);
    if (pickedSurcharges.has(id)) continue;
    pickedSurcharges.add(id);
    items.push({
      kind: "SURCHARGE",
      id: s.id,
      name: s.name,
      unit: "",
      quantity: 1000,
      amount: s.payable,
      taxRateBp: s.taxRateBp,
    });
  }
  if (!items.length) throw new RefundError("Chưa chọn món hoặc khoản thu khác để hoàn");

  const full =
    basis.lines.every((l) => l.refundedQty + (picked.get(l.id) ?? 0) >= l.soldQty) &&
    basis.surcharges.every((s) => s.refunded || pickedSurcharges.has(s.id));
  let amount = items.reduce((s, i) => s + i.amount, 0);
  // Hoàn hết: phần còn lại (tiền làm tròn) để tổng các phiếu bằng đúng số khách đã trả
  if (full) {
    const rest = basis.total - basis.refundedTotal - amount;
    if (rest !== 0) {
      items.push({
        kind: "ROUNDING",
        id: null,
        name: "Làm tròn",
        unit: "",
        quantity: 1000,
        amount: rest,
        taxRateBp: null,
      });
      amount += rest;
    }
  }
  if (amount <= 0) throw new RefundError("Các món đã chọn không có tiền để hoàn");
  if (basis.refundedTotal + amount > basis.total)
    throw new RefundError("Tổng tiền hoàn vượt số khách đã trả");
  return { items, amount, full, wholeInvoice: full && basis.refundedTotal === 0 };
}

/** Lựa chọn "Hoàn toàn bộ": mọi món, khoản thu khác còn lại. */
export function selectAll(basis: RefundBasis): RefundSelection {
  return {
    lines: basis.lines
      .filter((l) => l.soldQty > l.refundedQty)
      .map((l) => ({ id: l.id, quantity: l.soldQty - l.refundedQty })),
    surchargeIds: basis.surcharges.filter((s) => !s.refunded).map((s) => s.id),
  };
}
