// Ánh xạ đơn đã thu đủ sang dữ liệu hóa đơn điện tử (2.1.2, KE-HOACH 5.5 "Quy tắc phát hành").
// Hàm thuần: mọi số tiền lấy từ hàm tính tiền duy nhất (mục 5.3) nên tổng các dòng khớp tổng đơn.
import { mulRatio, type Money } from "@/lib/money";
import { taxIncluded, type TaxBucket, type TaxMethod } from "@/modules/orders/pricing";
import {
  EInvoiceDataError,
  type EInvoiceBuyer,
  type EInvoiceInput,
  type EInvoiceLine,
} from "./provider";

export interface MapItem {
  name: string;
  unit: string;
  quantity: number; // số lượng tính tiền (đã trừ trả lại)
  unitPrice: Money; // gồm topping
  discount: Money;
  amount: Money;
  taxRateBp: number | null;
  details?: string[]; // topping, món trong combo
}

export interface MapInput {
  invoiceId: string;
  orderCode: string;
  issuedAt: Date;
  tax: { method: TaxMethod; pricesIncludeTax: boolean };
  seller: { name: string; taxCode: string; address: string };
  buyer: EInvoiceBuyer | null;
  items: MapItem[];
  discountShares: { rateBp: number | null; amount: Money }[];
  surcharges: { name: string; amount: Money; taxRateBp: number | null }[];
  taxBuckets: TaxBucket[];
  rounding: Money;
  total: Money;
  paymentMethod: string;
}

const pct = (bp: number | null) => (bp === null ? null : bp / 100);
const sameRate = (a: number | null, b: number | null) => a === b;

/** Tiền thuế của một dòng trong mức thuế; số âm tính đối xứng. */
function lineTax(amount: Money, rateBp: number, pricesIncludeTax: boolean): Money {
  const abs = Math.abs(amount);
  const t = pricesIncludeTax ? taxIncluded(abs, rateBp) : mulRatio(abs, rateBp, 10000);
  return amount < 0 ? -t : t;
}

export function mapToEInvoice(m: MapInput): EInvoiceInput {
  const seller = {
    name: m.seller.name.trim(),
    taxCode: m.seller.taxCode.trim(),
    address: m.seller.address.trim(),
  };
  if (!seller.taxCode)
    throw new EInvoiceDataError("Chưa khai báo mã số thuế của quán (Cài đặt chung → Cửa hàng)");
  if (!seller.name || !seller.address)
    throw new EInvoiceDataError("Chưa khai báo tên hoặc địa chỉ của quán (Cài đặt chung)");
  const deduction = m.tax.method === "DEDUCTION";

  const lines: (EInvoiceLine & { rateBp: number | null })[] = [];
  for (const i of m.items) {
    if (i.quantity <= 0) continue;
    const name = i.details?.length ? `${i.name} (${i.details.join(", ")})` : i.name;
    lines.push({
      kind: "item",
      name: name.slice(0, 255),
      unit: i.unit,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discount: i.discount,
      amount: i.amount,
      amountBeforeTax: i.amount,
      vatRate: null,
      vatAmount: 0,
      rateBp: i.taxRateBp,
    });
  }
  // Giảm giá cả đơn: khấu trừ thì một dòng âm cho mỗi mức thuế; trực tiếp thì gộp một dòng
  const shares = deduction
    ? m.discountShares
    : m.discountShares.length
      ? [{ rateBp: null, amount: m.discountShares.reduce((s, d) => s + d.amount, 0) }]
      : [];
  for (const d of shares) {
    const rate = d.rateBp === null ? "KCT" : `${d.rateBp / 100}%`;
    lines.push({
      kind: "discount",
      name: shares.length > 1 ? `Giảm giá hóa đơn (thuế suất ${rate})` : "Giảm giá hóa đơn",
      unit: "",
      quantity: 1,
      unitPrice: -d.amount,
      discount: 0,
      amount: -d.amount,
      amountBeforeTax: -d.amount,
      vatRate: null,
      vatAmount: 0,
      rateBp: d.rateBp,
    });
  }
  for (const s of m.surcharges) {
    if (!s.amount) continue;
    lines.push({
      kind: "surcharge",
      name: s.name,
      unit: "",
      quantity: 1,
      unitPrice: s.amount,
      discount: 0,
      amount: s.amount,
      amountBeforeTax: s.amount,
      vatRate: null,
      vatAmount: 0,
      rateBp: s.taxRateBp,
    });
  }

  // Thuế từng dòng: phương pháp khấu trừ tách giá chưa thuế và tiền thuế; phần lệch do làm
  // tròn dồn vào dòng lớn nhất của mức để tổng thuế các dòng đúng bằng tiền thuế của mức.
  if (deduction) {
    for (const l of lines) l.vatRate = pct(l.rateBp);
    for (const b of m.taxBuckets) {
      const inBucket = lines.filter((l) => sameRate(l.rateBp, b.rateBp));
      if (b.rateBp === null || b.rateBp === 0) continue;
      for (const l of inBucket) l.vatAmount = lineTax(l.amount, b.rateBp, m.tax.pricesIncludeTax);
      const rest = b.tax - inBucket.reduce((s, l) => s + l.vatAmount, 0);
      if (rest !== 0 && inBucket.length) {
        const biggest = inBucket.reduce((a, l) => (l.amount > a.amount ? l : a));
        biggest.vatAmount += rest;
      }
      for (const l of inBucket)
        l.amountBeforeTax = m.tax.pricesIncludeTax ? l.amount - l.vatAmount : l.amount;
    }
  }
  if (m.rounding) {
    lines.push({
      kind: "rounding",
      name: "Làm tròn",
      unit: "",
      quantity: 1,
      unitPrice: m.rounding,
      discount: 0,
      amount: m.rounding,
      amountBeforeTax: m.rounding,
      vatRate: null,
      vatAmount: 0,
      rateBp: null,
    });
  }

  const out: EInvoiceLine[] = lines.map((l) => ({
    kind: l.kind,
    name: l.name,
    unit: l.unit,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discount: l.discount,
    amount: l.amount,
    amountBeforeTax: l.amountBeforeTax,
    vatRate: l.vatRate,
    vatAmount: l.vatAmount,
  }));
  const totalBeforeTax = out.reduce((s, l) => s + l.amountBeforeTax, 0);
  const totalTax = out.reduce((s, l) => s + l.vatAmount, 0);
  if (totalBeforeTax + totalTax !== m.total)
    throw new EInvoiceDataError(
      `Tổng các dòng (${totalBeforeTax + totalTax}) lệch tổng đơn (${m.total}), báo người cài đặt`,
    );
  const taxBreakdown = deduction
    ? m.taxBuckets.map((b) => ({
        vatRate: pct(b.rateBp),
        amountBeforeTax: b.base,
        vatAmount: b.tax,
      }))
    : [];
  return {
    invoiceId: m.invoiceId,
    orderCode: m.orderCode,
    issuedAt: m.issuedAt.toISOString(),
    invoiceType: deduction ? "VAT" : "SALES",
    pricesIncludeTax: m.tax.pricesIncludeTax,
    seller,
    buyer: m.buyer,
    lines: out,
    taxBreakdown,
    totalBeforeTax,
    totalTax,
    total: m.total,
    paymentMethod: m.paymentMethod,
  };
}

/** Món, khoản thu khác của phiếu hoàn (số tiền là tiền khách thực trả, gồm thuế). */
export interface RefundLineInput {
  kind: "ITEM" | "SURCHARGE" | "ROUNDING";
  name: string;
  unit: string;
  quantity: number; // số lượng thật (có thể lẻ)
  amount: Money;
  taxRateBp: number | null;
}

/**
 * Dòng hóa đơn điều chỉnh giảm cho một phiếu hoàn (2.2.4, KE-HOACH 5.4): mỗi món, khoản thu khác,
 * phần làm tròn thành một dòng âm. Tổng các dòng (chưa thuế + thuế) bằng đúng âm số tiền hoàn.
 */
/** Đổi dấu, không sinh "−0" */
const neg = (x: number) => (x === 0 ? 0 : -x);

export function refundAdjustmentLines(
  items: RefundLineInput[],
  tax: { method: TaxMethod; pricesIncludeTax: boolean },
): EInvoiceLine[] {
  const deduction = tax.method === "DEDUCTION";
  return items
    .filter((i) => i.amount !== 0)
    .map((i) => {
      const rate = i.kind === "ROUNDING" ? null : i.taxRateBp;
      const vat = deduction && rate ? taxIncluded(i.amount, rate) : 0;
      const before = i.amount - vat;
      // Thành tiền theo cách nhập giá: giá chưa gồm thuế thì ghi số chưa thuế
      const amount = deduction && !tax.pricesIncludeTax ? before : i.amount;
      const quantity = i.kind === "ITEM" ? i.quantity : 1;
      return {
        kind: i.kind === "ITEM" ? "item" : i.kind === "SURCHARGE" ? "surcharge" : "rounding",
        name: i.name.slice(0, 255),
        unit: i.unit,
        quantity,
        unitPrice: neg(Math.round(amount / quantity)),
        discount: 0,
        amount: neg(amount),
        amountBeforeTax: neg(before),
        vatRate: deduction ? pct(rate) : null,
        vatAmount: neg(vat),
      };
    });
}
