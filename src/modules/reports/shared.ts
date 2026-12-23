import { z } from "zod";

// Hóa đơn và báo cáo (1B.5, KE-HOACH 5.8): phần dùng chung máy chủ và giao diện.

export const dayKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ, cần dạng YYYY-MM-DD");

export const ORDER_TYPE_LABEL: Record<string, string> = {
  DINE_IN: "Tại bàn",
  TAKEAWAY: "Mang về",
  // Chỉ đơn từ app có loại này; quán tự giao thì bán mang về (quyết định 85)
  DELIVERY: "Đơn app",
};

export const METHOD_KINDS = [
  "CASH",
  "BANK",
  "CARD",
  "APP",
  "DEPOSIT",
  "POINTS",
  "PREPAID",
  "DEBT",
] as const;
export const METHOD_KIND_LABEL: Record<(typeof METHOD_KINDS)[number], string> = {
  CASH: "Tiền mặt",
  BANK: "Chuyển khoản",
  CARD: "Thẻ",
  APP: "App đối soát",
  DEPOSIT: "Cọc đặt bàn",
  POINTS: "Điểm thành viên",
  PREPAID: "Thẻ trả trước",
  DEBT: "Ghi nợ",
};

export const INVOICE_STATUSES = ["COMPLETED", "CANCELLED", "MERGED"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  MERGED: "Đã ghép",
};

export const EINVOICE_STATUS_LABEL: Record<string, string> = {
  PENDING: "HĐĐT chờ gửi",
  SENDING: "HĐĐT đang gửi",
  ISSUED: "HĐĐT đã phát hành",
  FAILED: "HĐĐT lỗi",
  CANCELLED: "HĐĐT đã hủy",
  REPLACED: "HĐĐT đã thay thế",
  ADJUSTED: "HĐĐT đã điều chỉnh",
};

/** Lọc danh sách hóa đơn (1B.5.1). Ngày là ngày bán hàng; bỏ trống là hôm nay. */
export const invoiceFilterSchema = z.object({
  from: dayKeySchema.optional(),
  to: dayKeySchema.optional(),
  shiftId: z.string().max(26).optional(),
  tableId: z.string().max(26).optional(),
  staffId: z.string().max(26).optional(),
  method: z.enum(METHOD_KINDS).optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type InvoiceFilter = z.infer<typeof invoiceFilterSchema>;

export interface InvoiceRow {
  id: string;
  /** Có khi danh sách gộp nhiều chi nhánh */
  branchId?: string;
  code: string;
  status: InvoiceStatus;
  businessDay: string; // ngày bán hàng lúc đóng đơn
  closedAt: string;
  type: string;
  label: string; // "Bàn 3", "Mang về #12"
  guests: number;
  cashier: string | null;
  staff: string | null;
  methods: string[];
  itemsTotal: number;
  discount: number;
  surcharge: number;
  tax: number;
  rounding: number;
  total: number;
  refunded: number; // đã hoàn ở các phiếu hoàn (2.2)
  einvoice: string | null;
  shift: string | null;
  note: string | null; // lý do hủy, ghép vào đơn nào
}

export interface InvoiceList {
  from: string;
  to: string;
  today: string;
  rows: InvoiceRow[];
  total: number; // số dòng khớp bộ lọc
  summary: {
    receipts: number;
    revenue: number;
    cancelled: number;
    merged: number;
    einvoicePending: number;
  };
}

export interface ReportItem {
  name: string;
  unit: string;
  byWeight: boolean;
  qty: number; // phần nghìn
  amount: number;
  cancelledQty: number;
  cancelledAmount: number;
}

export interface CancelLine {
  /** Có khi báo cáo gộp nhiều chi nhánh */
  branchId?: string;
  at: string;
  order: string;
  label: string;
  name: string;
  qty: number; // phần nghìn
  amount: number;
  reason: string;
  by: string | null;
  approvedBy: string | null;
  afterProvisional: boolean; // hủy sau khi đã in tạm tính
}

export interface MethodTotal {
  kind: string;
  name: string;
  amount: number;
  count: number;
}

/**
 * Phần từng dòng của báo cáo gộp nhiều chi nhánh, cộng lại thành con số (quyết định 152): chuỗi trăm chi nhánh thì
 * không ai đọc nổi danh sách ca hay phiếu thu chi của mọi nơi.
 */
export interface SalesSums {
  shifts: {
    count: number;
    open: number;
    receipts: number;
    revenue: number;
    expectedCash: number;
    /** Số ca đếm tiền bị lệch, và tổng chênh lệch */
    off: number;
    difference: number;
  };
  vouchers: { kind: "IN" | "OUT"; category: string; count: number; amount: number }[];
  cancelledOrders: number;
}

/** Số liệu bán hàng của một kỳ (ngày bán hàng, ca, khoảng ngày). */
export interface SalesReport {
  kind: "day" | "shift" | "range";
  title: string;
  day: string | null;
  from: string;
  to: string;
  generatedAt: string;
  cutoff: string;
  receipts: number;
  guests: number;
  revenue: number;
  /** Doanh thu thuần = doanh thu − tiền hoàn trong kỳ (2.2, KE-HOACH 5.4) */
  netRevenue: number;
  gross: number; // tiền hàng trước giảm giá món
  itemDiscount: number;
  orderDiscount: number;
  surcharge: number;
  taxTotal: number;
  taxAdded: number;
  rounding: number;
  discountCount: number; // số lần giảm giá (dòng món + cả đơn)
  byMethod: MethodTotal[];
  byType: { type: string; label: string; amount: number; count: number }[];
  items: ReportItem[];
  cancels: {
    count: number;
    amount: number;
    afterProvisional: number;
    byReason: { reason: string; count: number; amount: number }[];
    lines: CancelLine[];
  };
  cancelledOrders: {
    branchId?: string;
    code: string;
    label: string;
    reason: string | null;
    at: string;
    by: string | null;
  }[];
  /** Phiếu hoàn tiền lập trong kỳ (theo ngày bán hàng, ca lúc lập phiếu) */
  refunds: {
    count: number;
    amount: number;
    byMethod: MethodTotal[];
    list: {
      branchId?: string;
      code: string;
      order: string;
      at: string;
      by: string;
      method: string;
      amount: number;
      reason: string;
    }[];
  };
  vouchers: {
    in: number;
    out: number;
    list: {
      branchId?: string;
      code: string;
      kind: "IN" | "OUT";
      category: string;
      amount: number;
      person: string | null;
      note: string | null;
      at: string;
      by: string;
    }[];
  };
  shifts: {
    branchId?: string;
    id: string;
    name: string;
    status: "OPEN" | "CLOSED";
    openedBy: string;
    closedBy: string | null;
    openedAt: string;
    closedAt: string | null;
    receipts: number;
    revenue: number;
    expectedCash: number;
    countedCash: number | null;
    difference: number | null;
  }[];
  /** Báo cáo ca: tiền mặt trong két (mục 5.4). */
  cash: {
    openingCash: number;
    cashSales: number;
    cashVoids: number;
    cashRefunds: number;
    cashIn: number;
    cashOut: number;
    expectedCash: number;
    countedCash: number | null;
    difference: number | null;
    diffReason: string | null;
  } | null;
  /** Đơn đang mở lúc xem (chỉ có khi kỳ gồm lúc này). */
  open: { orders: number; guests: number; amount: number; paid: number } | null;
  /** Chỉ có ở báo cáo gộp nhiều chi nhánh: màn hình hiện các số này thay cho danh sách từng dòng. */
  sums?: SalesSums;
}

export interface Dashboard {
  range: DashboardRange;
  label: string;
  days: { from: string; to: string };
  generatedAt: string;
  cutoff: string;
  report: SalesReport;
  compare: { revenue: number; label: string } | null;
  tables: { busy: number; total: number };
  seated: number; // khách đang ngồi
  daily: { day: string; revenue: number; receipts: number; partial: boolean }[];
  expectedCash: { shift: string; amount: number } | null;
}

export const DASHBOARD_RANGES = ["today", "yesterday", "7d", "month"] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];
export const DASHBOARD_RANGE_LABEL: Record<DashboardRange, string> = {
  today: "Hôm nay",
  yesterday: "Hôm qua",
  "7d": "7 ngày",
  month: "Tháng này",
};

/** Cộng/trừ số ngày cho ngày bán hàng dạng YYYY-MM-DD. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** Số lượng hiển thị kèm đơn vị cho món theo cân: "14,2 kg"; món thường: "12". */
export function qtyLabel(
  milli: number,
  unit: string,
  byWeight: boolean,
  fmt: (m: number) => string,
) {
  return byWeight ? `${fmt(milli)} ${unit}` : fmt(milli);
}
