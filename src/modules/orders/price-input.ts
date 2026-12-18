import { toMilli } from "@/lib/quantity";
import {
  priceOrder,
  type PriceInput,
  type PriceResult,
  type PricingSettings,
  type TaxMethod,
} from "./pricing";

// Dựng đầu vào cho hàm tính tiền từ các dòng trong cơ sở dữ liệu. Một chỗ duy nhất để
// màn hình (getOrder), lúc ghi đơn (recalcOrder) và bản in tính ra cùng một con số.

type Decimalish = { toString(): string } | string | number;

export interface ItemRow {
  id: string;
  unitPrice: number;
  quantity: Decimalish;
  returnedQty: Decimalish;
  modifierTotal: number;
  discount: number;
  discountRate: number | null;
  taxRateBp: number | null;
  status: string;
}

export interface DiscountRow {
  type: "PERCENT" | "AMOUNT";
  value: number;
}

export interface SurchargeRow {
  id: string;
  name: string;
  type: "PERCENT" | "AMOUNT";
  value: number;
  taxRateBp: number | null;
  active: boolean;
}

export interface PricingSnapshot {
  tax: { method: TaxMethod; pricesIncludeTax: boolean };
  price: PriceResult;
}

/** Đơn trước khi có pricing_snapshot. Khôi phục cách tính từ số đã ghi, không đọc cài đặt mới. */
export function legacyPricing(order: {
  items: ItemRow[];
  discount: DiscountRow | null;
  surcharges: SurchargeRow[];
  taxTotal: number;
  taxAdded: number;
  rounding: number;
  total: number;
  einvoice: { payload: unknown } | null;
}): PricingSnapshot {
  const sent = order.einvoice?.payload as {
    invoiceType?: string;
    pricesIncludeTax?: boolean;
  } | null;
  // Khi không có tiền thuế, hóa đơn đã gửi là căn cứ để phân biệt thuế 0% với trực tiếp.
  const method = order.taxTotal > 0 || sent?.invoiceType === "VAT" ? "DEDUCTION" : "DIRECT";
  const pricesIncludeTax = order.taxTotal ? order.taxAdded === 0 : (sent?.pricesIncludeTax ?? true);
  const price = priceOrder(
    priceInput(order.items, order.discount, order.surcharges, {
      taxMethod: method,
      pricesIncludeTax,
      roundingMode: "nearest",
      roundingStep: 0,
    }),
  );
  return {
    tax: { method, pricesIncludeTax },
    price: { ...price, rounding: order.rounding, total: order.total },
  };
}

const qty = (v: Decimalish) => toMilli(typeof v === "number" ? v : v.toString());

export function priceInput(
  items: ItemRow[],
  discount: DiscountRow | null,
  surcharges: SurchargeRow[],
  settings: PricingSettings,
): PriceInput {
  return {
    settings,
    lines: items.map((i) => ({
      id: i.id,
      unitPrice: i.unitPrice,
      quantity: qty(i.quantity),
      returnedQty: qty(i.returnedQty),
      modifierTotal: i.modifierTotal,
      discount: i.discount,
      discountRate: i.discountRate,
      taxRateBp: i.taxRateBp,
      counted: i.status !== "CANCELLED" && i.status !== "PENDING_CONFIRM",
    })),
    orderDiscount: discount ? { type: discount.type, value: discount.value } : null,
    surcharges: surcharges
      .filter((s) => s.active)
      .map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        value: s.value,
        taxRateBp: s.taxRateBp,
      })),
  };
}
