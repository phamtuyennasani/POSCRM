// Dữ liệu mẫu để xem trước và in thử mẫu in (0.9.2, 0.9.4, 1A.3.5).
// Tiền của hóa đơn mẫu đi qua hàm tính tiền thật, nên bảng thuế khớp với cài đặt thuế của quán.
import { priceOrder, type TaxMethod } from "@/modules/orders/pricing";
import type { PrintDoc } from "./document";
import {
  billDoc,
  kitchenTicketDoc,
  shiftDoc,
  type BillData,
  type BillLine,
  type ShiftData,
  type StoreInfo,
  type TicketContent,
} from "./docs";
import {
  TEMPLATE_DEFAULTS,
  type AnyTemplateOptions,
  type BillOptions,
  type KitchenOptions,
  type ShiftOptions,
  type TemplateKind,
} from "./templates";

export interface SampleTax {
  method: TaxMethod;
  pricesIncludeTax: boolean;
}

const SAMPLE_AT = "2026-12-14T04:42:00.000Z"; // 11:42 giờ Việt Nam

const SAMPLE_LINES: (Omit<BillLine, "amount"> & { modifierTotal?: number })[] = [
  { name: "Lẩu thái hải sản", quantity: 2, unit: "nồi", unitPrice: 180_000, taxRateBp: 800 },
  {
    name: "Cá chẽm hấp xì dầu",
    quantity: 1.35,
    unit: "kg",
    unitPrice: 320_000,
    taxRateBp: 800,
    note: "Ít hành",
  },
  { name: "Bia Tiger lon", quantity: 5, unit: "lon", unitPrice: 25_000, taxRateBp: 1000 },
  {
    name: "Trà sữa (L)",
    quantity: 1,
    unit: "ly",
    unitPrice: 45_000,
    taxRateBp: 800,
    modifiers: [{ name: "Trân châu", quantity: 2 }],
  },
  {
    name: "Combo trưa",
    quantity: 1,
    unit: "set",
    unitPrice: 99_000,
    taxRateBp: 800,
    children: [
      { name: "Cơm gà", quantity: 1 },
      { name: "Canh chua", quantity: 1 },
      { name: "Trà đá", quantity: 1 },
    ],
  },
  { name: "Rau muống xào tỏi", quantity: 1, unit: "đĩa", unitPrice: 65_000, taxRateBp: 800 },
];

/** Hóa đơn mẫu: 6 món hai mức thuế, phí phục vụ 5%, làm tròn tới 1.000đ. */
export function sampleBillData(tax: SampleTax, kind: "RECEIPT" | "PROVISIONAL"): BillData {
  const priced = priceOrder({
    lines: SAMPLE_LINES.map((l, i) => ({
      id: String(i),
      unitPrice: l.unitPrice,
      quantity: Math.round(l.quantity * 1000),
      taxRateBp: l.taxRateBp,
    })),
    surcharges: [{ name: "Phí phục vụ 5%", type: "PERCENT", value: 500, taxRateBp: 800 }],
    settings: {
      taxMethod: tax.method,
      pricesIncludeTax: tax.pricesIncludeTax,
      roundingStep: 1000,
      roundingMode: "nearest",
    },
  });
  const cash = 400_000;
  return {
    code: "HD-000318",
    tables: "Bàn 3",
    guestCount: 4,
    cashier: "Mai",
    at: SAMPLE_AT,
    lines: SAMPLE_LINES.map((l, i) => ({ ...l, amount: priced.lines[i].amount })),
    itemsTotal: priced.itemsTotal,
    orderDiscount: priced.orderDiscount,
    surcharges: priced.surcharges,
    taxAdded: priced.taxAdded,
    rounding: priced.rounding,
    total: priced.total,
    taxBuckets: priced.taxBuckets,
    tax,
    payments:
      kind === "RECEIPT"
        ? [
            { label: "Tiền mặt", amount: cash },
            { label: "Chuyển khoản", amount: priced.total - cash },
          ]
        : undefined,
    received: kind === "RECEIPT" ? 500_000 : null,
    change: kind === "RECEIPT" ? 500_000 - cash : null,
    paymentQr:
      kind === "PROVISIONAL"
        ? {
            data: "https://poscrm.local/vietqr-mau",
            caption: "Quét mã để chuyển khoản (mẫu)",
          }
        : null,
    lookup:
      kind === "RECEIPT"
        ? { url: "https://poscrm.local/tra-cuu/HD-000318", code: "HD-000318" }
        : null,
    customer: null,
    printCount: kind === "PROVISIONAL" ? 1 : undefined,
  };
}

export function sampleTicketContent(kind: "KITCHEN" | "CANCEL"): TicketContent {
  return {
    orderCode: "DH-000318",
    orderType: "DINE_IN",
    tables: "Bàn 3",
    queueNumber: null,
    guestCount: 4,
    staff: "Mai",
    station: "Bếp nóng",
    at: SAMPLE_AT,
    reason: kind === "CANCEL" ? "Khách đổi món" : null,
    items:
      kind === "CANCEL"
        ? [
            {
              name: "Rau muống xào tỏi",
              quantity: 1,
              unit: "đĩa",
              modifiers: [],
              note: null,
              priority: false,
              takeaway: false,
              combo: null,
            },
          ]
        : [
            {
              name: "Lẩu thái hải sản",
              quantity: 2,
              unit: "nồi",
              modifiers: ["Thêm mực"],
              note: "Ít cay",
              priority: true,
              takeaway: false,
              combo: null,
            },
            {
              name: "Cá chẽm hấp xì dầu",
              quantity: 1.35,
              unit: "kg",
              modifiers: [],
              note: "Ít hành",
              priority: false,
              takeaway: false,
              combo: null,
            },
            {
              name: "Cơm gà",
              quantity: 1,
              unit: "phần",
              modifiers: [],
              note: null,
              priority: false,
              takeaway: true,
              combo: "Combo trưa",
            },
          ],
  };
}

export function sampleShiftData(): ShiftData {
  return {
    code: "CA-0042",
    cashier: "Mai",
    openedAt: "2026-12-14T00:00:00.000Z",
    closedAt: "2026-12-14T08:05:00.000Z",
    receiptCount: 38,
    revenue: 12_480_000,
    discountTotal: 150_000,
    payments: [
      { label: "Tiền mặt", amount: 7_230_000 },
      { label: "Chuyển khoản", amount: 3_950_000 },
      { label: "Thẻ", amount: 1_100_000 },
    ],
    openingCash: 1_000_000,
    cashSales: 7_230_000,
    deposits: {
      held: { total: 350_000, bookings: 3 },
      receivedCash: 50_000,
      receivedBank: 100_000,
      appliedPrevious: 200_000,
      appliedCurrent: 0,
      reversedPrevious: 0,
      returnedCash: 0,
      returnedBank: 0,
      appliedUnknown: 0,
    },
    cashIn: [{ label: "PT-0042 Cọc đặt bàn", amount: 50_000 }],
    cashOut: [{ label: "Mua đá", amount: 120_000 }],
    expectedCash: 8_160_000,
    countedCash: 8_150_000,
    cancelledItems: 3,
    cancelledOrders: 1,
  };
}

/** Phiếu mẫu của một loại mẫu in, dựng theo tùy chọn đang chỉnh (chưa cần lưu). */
export function sampleTemplateDoc(
  kind: TemplateKind,
  options: AnyTemplateOptions,
  store: StoreInfo,
  tax: SampleTax,
): PrintDoc {
  switch (kind) {
    case "RECEIPT":
    case "PROVISIONAL":
      return billDoc(kind, sampleBillData(tax, kind), options as BillOptions, store);
    case "KITCHEN":
      return kitchenTicketDoc("ORDER", sampleTicketContent("KITCHEN"), options as KitchenOptions);
    case "CANCEL":
      return kitchenTicketDoc("CANCEL", sampleTicketContent("CANCEL"), options as KitchenOptions);
    case "SHIFT":
      return shiftDoc(sampleShiftData(), options as ShiftOptions, store);
  }
}

/** Hóa đơn mẫu để in thử máy in (0.9.2, 0.9.4): đủ dấu tiếng Việt, mã QR, hai mức thuế. */
export function sampleReceipt(store: StoreInfo): PrintDoc {
  const doc = billDoc(
    "RECEIPT",
    sampleBillData({ method: "DEDUCTION", pricesIncludeTax: true }, "RECEIPT"),
    {
      ...TEMPLATE_DEFAULTS.RECEIPT,
      title: "HÓA ĐƠN BÁN HÀNG (IN THỬ)",
      footer: "Đủ dấu tiếng Việt: ă â đ ê ô ơ ư · Ă Â Đ Ê Ô Ơ Ư · ỹ ỵ ự ừ ữ ẫ ậ ẻ ẽ",
    },
    store,
  );
  return { ...doc, title: "In thử hóa đơn mẫu" };
}
