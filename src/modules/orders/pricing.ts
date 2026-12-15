// Hàm tính tiền duy nhất (KE-HOACH mục 5.3, 1A.4.10). Hàm thuần, không đọc cơ sở dữ liệu,
// dùng chung cho màn hình, bản in và hóa đơn điện tử. Mỗi bước ra một con số riêng:
//   1. Tiền hàng = tổng (đơn giá × số lượng + topping − giảm giá từng món)
//   2. Giảm giá cả đơn (% hoặc số tiền)
//   3. Thu khác (% × (tiền hàng − giảm giá cả đơn) hoặc số tiền cố định), mỗi khoản có thuế suất riêng
//   4. Thuế theo phương pháp và cài đặt "giá đã gồm thuế"
//   5. Làm tròn, lưu riêng số tiền làm tròn
//   6. Tổng = tiền hàng − giảm giá cả đơn + thu khác + thuế cộng thêm ± làm tròn
import { allocate, divRoundHalfUp, mulRatio, roundTo, type Money } from "@/lib/money";
import { lineAmount, type Milli } from "@/lib/quantity";

export type TaxMethod = "DIRECT" | "DEDUCTION";

export interface PriceLine {
  id: string;
  unitPrice: Money; // đơn giá đã chụp (dòng con combo là 0)
  quantity: Milli; // số lượng gọi (phần nghìn)
  returnedQty?: Milli; // khách trả lại khi kiểm đồ
  modifierTotal?: Money; // tiền topping cho một đơn vị món
  discount?: Money; // giảm giá dòng, tính bằng đồng
  discountRate?: number | null; // giảm theo %: phần vạn (1000 = 10%), có thì bỏ qua discount
  taxRateBp: number | null; // phần vạn: 800 = 8%; null là không chịu thuế
  counted?: boolean; // false: dòng không tính tiền (đã hủy, chờ xác nhận QR)
}

export interface Adjustment {
  type: "PERCENT" | "AMOUNT";
  value: number; // PERCENT: phần vạn (1000 = 10%); AMOUNT: đồng
}

export interface Surcharge extends Adjustment {
  id?: string;
  name: string;
  taxRateBp: number | null;
}

export interface PricingSettings {
  taxMethod: TaxMethod;
  pricesIncludeTax: boolean;
  roundingStep: number; // 0 hoặc 1 là không làm tròn; ví dụ 1000
  roundingMode: "nearest" | "up" | "down";
}

export interface PriceInput {
  lines: PriceLine[];
  orderDiscount?: Adjustment | null;
  surcharges?: Surcharge[];
  settings: PricingSettings;
}

export interface TaxBucket {
  rateBp: number | null;
  gross: Money; // tiền ở mức thuế này sau giảm giá cả đơn (theo cách nhập giá)
  base: Money; // giá chưa thuế
  tax: Money;
}

export interface PriceResult {
  lines: { id: string; gross: Money; discount: Money; amount: Money }[]; // gross: trước giảm giá dòng
  itemsTotal: Money;
  orderDiscount: Money;
  /** Phần giảm giá cả đơn chia vào từng mức thuế (hóa đơn điện tử ghi thành dòng âm, 2.1.2). */
  discountShares: { rateBp: number | null; amount: Money }[];
  surcharges: { id?: string; name: string; amount: Money; taxRateBp: number | null }[];
  surchargeTotal: Money;
  taxBuckets: TaxBucket[];
  taxTotal: Money;
  taxAdded: Money;
  subtotalBeforeRounding: Money;
  rounding: Money;
  total: Money;
}

function adjustmentAmount(adj: Adjustment | null | undefined, base: Money): Money {
  if (!adj || adj.value <= 0 || base <= 0) return 0;
  const v = adj.type === "PERCENT" ? mulRatio(base, Math.min(adj.value, 10000), 10000) : adj.value;
  return Math.min(v, base);
}

/** Tiền thuế nằm trong một số tiền đã gồm thuế: gross × r ÷ (1 + r), làm tròn tới đồng. */
export function taxIncluded(gross: Money, rateBp: number): Money {
  return divRoundHalfUp(BigInt(gross) * BigInt(rateBp), BigInt(10000 + rateBp));
}

export function priceOrder(input: PriceInput): PriceResult {
  const { settings } = input;
  // 1. Tiền hàng
  const lines = input.lines.map((l) => {
    if (l.counted === false)
      return { id: l.id, gross: 0, discount: 0, amount: 0, rateBp: l.taxRateBp };
    const qty = Math.max(0, l.quantity - (l.returnedQty ?? 0));
    const gross = lineAmount(l.unitPrice + (l.modifierTotal ?? 0), qty);
    // Giảm theo % tính lại theo số lượng còn lại; theo số tiền thì không vượt thành tiền
    const discount =
      l.discountRate != null
        ? mulRatio(gross, Math.min(Math.max(l.discountRate, 0), 10000), 10000)
        : Math.min(Math.max(l.discount ?? 0, 0), gross);
    return { id: l.id, gross, discount, amount: gross - discount, rateBp: l.taxRateBp };
  });
  const itemsTotal = lines.reduce((s, l) => s + l.amount, 0);

  // 2. Giảm giá cả đơn
  const orderDiscount = adjustmentAmount(input.orderDiscount, itemsTotal);

  // 3. Thu khác
  const surchargeBase = itemsTotal - orderDiscount;
  const surcharges = (input.surcharges ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    amount:
      s.type === "PERCENT"
        ? mulRatio(surchargeBase, s.value, 10000)
        : surchargeBase > 0
          ? s.value
          : 0,
    taxRateBp: s.taxRateBp,
  }));
  const surchargeTotal = surcharges.reduce((s, x) => s + x.amount, 0);

  // 4. Thuế: gom theo mức. Giảm giá cả đơn chia theo tỷ lệ tiền của từng mức
  //    (cách chia chờ kế toán xác nhận, KE-HOACH 5.3 mục A).
  const bucketMap = new Map<string, { rateBp: number | null; gross: Money }>();
  const key = (r: number | null) => (r === null ? "none" : String(r));
  for (const l of lines) {
    if (l.amount === 0) continue;
    const k = key(l.rateBp);
    const b = bucketMap.get(k) ?? { rateBp: l.rateBp, gross: 0 };
    b.gross += l.amount;
    bucketMap.set(k, b);
  }
  const itemBuckets = [...bucketMap.values()];
  const shares = allocate(
    orderDiscount,
    itemBuckets.map((b) => b.gross),
  );
  itemBuckets.forEach((b, i) => (b.gross -= shares[i]));
  const discountShares = itemBuckets
    .map((b, i) => ({ rateBp: b.rateBp, amount: shares[i] }))
    .filter((d) => d.amount !== 0);
  for (const s of surcharges) {
    if (s.amount === 0) continue;
    const k = key(s.taxRateBp);
    const b = bucketMap.get(k) ?? { rateBp: s.taxRateBp, gross: 0 };
    b.gross += s.amount;
    bucketMap.set(k, b);
  }
  const taxBuckets: TaxBucket[] = [...bucketMap.values()]
    .filter((b) => b.gross !== 0)
    .sort((a, b) => (b.rateBp ?? -1) - (a.rateBp ?? -1))
    .map((b) => {
      if (settings.taxMethod === "DIRECT" || b.rateBp === null || b.rateBp === 0) {
        return { rateBp: b.rateBp, gross: b.gross, base: b.gross, tax: 0 };
      }
      if (settings.pricesIncludeTax) {
        const tax = taxIncluded(b.gross, b.rateBp);
        return { rateBp: b.rateBp, gross: b.gross, base: b.gross - tax, tax };
      }
      const tax = mulRatio(b.gross, b.rateBp, 10000);
      return { rateBp: b.rateBp, gross: b.gross + tax, base: b.gross, tax };
    });
  const taxTotal = settings.taxMethod === "DIRECT" ? 0 : taxBuckets.reduce((s, b) => s + b.tax, 0);
  const taxAdded = settings.taxMethod === "DEDUCTION" && !settings.pricesIncludeTax ? taxTotal : 0;

  // 5, 6. Làm tròn và tổng
  const subtotalBeforeRounding = itemsTotal - orderDiscount + surchargeTotal + taxAdded;
  const rounded = roundTo(subtotalBeforeRounding, settings.roundingStep, settings.roundingMode);
  return {
    lines: lines.map(({ id, gross, discount, amount }) => ({ id, gross, discount, amount })),
    itemsTotal,
    orderDiscount,
    discountShares,
    surcharges,
    surchargeTotal,
    taxBuckets,
    taxTotal,
    taxAdded,
    subtotalBeforeRounding,
    rounding: rounded - subtotalBeforeRounding,
    total: rounded,
  };
}

/** Thuế suất áp cho một món lúc gọi (KE-HOACH 5.3): chụp vào dòng, hóa đơn đã lập giữ nguyên. */
export function resolveTaxRate(
  product: { taxRate: string; alcoholTobacco: boolean },
  defaults: { rateBp: number; rateAfterBp: number; switchDay: string },
  businessDay: string,
): number | null {
  if (product.alcoholTobacco) return 1000; // bia, rượu, thuốc lá không được giảm thuế
  switch (product.taxRate) {
    case "R10":
      return 1000;
    case "R8":
      return 800;
    case "R5":
      return 500;
    case "R0":
      return 0;
    case "EXEMPT":
      return null;
    default:
      return defaults.switchDay && businessDay >= defaults.switchDay
        ? defaults.rateAfterBp
        : defaults.rateBp;
  }
}

/** "8%" từ 800 phần vạn; null là "KCT" (không chịu thuế). */
export function taxRateLabel(rateBp: number | null): string {
  if (rateBp === null) return "KCT";
  const p = rateBp / 100;
  return `${Number.isInteger(p) ? p : p.toFixed(1)}%`;
}
