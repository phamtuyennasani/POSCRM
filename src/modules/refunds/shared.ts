// Phần dùng chung máy chủ và màn hình của phiếu hoàn tiền (2.2, KE-HOACH 5.4 "Quy tắc hoàn tiền").
import { z } from "zod";
import type { RefundBasis } from "./compute";

export const refundSchema = z.object({
  orderId: z.string().length(26),
  lines: z
    .array(z.object({ id: z.string().length(26), quantity: z.number().positive().max(100000) }))
    .max(300)
    .default([]),
  surchargeIds: z.array(z.string().length(26)).max(50).default([]),
  methodId: z.string().length(26, "Chọn hình thức hoàn"),
  reason: z.string().trim().min(1, "Nhập lý do hoàn tiền").max(200),
  print: z.boolean().optional(),
  restock: z.boolean().default(false),
});
export type RefundInput = z.input<typeof refundSchema>;

export const refundFilterSchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  q: z.string().trim().max(50).optional(),
  approver: z.string().length(26).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export type MethodKind = "CASH" | "BANK" | "CARD" | "APP";

/** Trạng thái hóa đơn điện tử đi kèm phiếu hoàn (2.2.4) */
export type RefundEInvoiceState =
  | "none" // đơn không có hóa đơn điện tử, hoặc hóa đơn đã hủy trước đó
  | "waiting" // chờ hóa đơn gốc phát hành, hoặc chờ gửi
  | "sending"
  | "done"
  | "failed";

export interface RefundEInvoice {
  state: RefundEInvoiceState;
  kind: "ADJUST" | "CANCEL" | null;
  label: string;
  error: string | null;
}

export interface RefundItemView {
  kind: "ITEM" | "SURCHARGE" | "ROUNDING";
  name: string;
  unit: string;
  quantity: number;
  amount: number;
}

export interface RefundRow {
  id: string;
  /** Chi nhánh lập phiếu: bảng gộp nhiều chi nhánh ghi phiếu của nơi nào, in lại gửi về đúng nơi đó */
  branchId: string;
  code: string;
  orderId: string;
  orderCode: string;
  at: string;
  businessDay: string;
  shift: string;
  summary: string; // "1 Bò lúc lắc, 2 Trà đá" hoặc "Toàn bộ đơn"
  items: RefundItemView[];
  amount: number;
  kind: MethodKind;
  method: string;
  by: string;
  approvedBy: string | null;
  reason: string;
  einvoice: RefundEInvoice;
  printCount: number;
}

export interface RefundList {
  from: string;
  to: string;
  today: string;
  /** Phần đang xem; `stats` tính trên mọi phiếu của kỳ */
  rows: RefundRow[];
  approvers: { id: string; name: string }[];
  stats: {
    amount: number;
    count: number;
    revenue: number; // doanh thu cùng kỳ để tính tỷ lệ
    rateBp: number | null; // tỷ lệ hoàn trên doanh thu, phần vạn
    einvoicePending: number;
  };
}

/** Dữ liệu cho hộp thoại hoàn tiền của một hóa đơn */
export interface RefundBasisView extends RefundBasis {
  orderId: string;
  orderCode: string;
  remaining: number; // còn hoàn được
  methods: { id: string; kind: MethodKind; name: string }[];
  defaultMethodId: string | null;
  shiftOpen: boolean;
  /** Đơn từ app: phần còn hoàn được qua app; đơn thường là null */
  appRefundable: number | null;
  einvoice: string | null; // ghi chú hóa đơn điện tử sẽ làm gì
  refunds: RefundRow[];
}

export const EINVOICE_STATE_TONE: Record<
  RefundEInvoiceState,
  "gray" | "amber" | "blue" | "green" | "red"
> = {
  none: "gray",
  waiting: "amber",
  sending: "blue",
  done: "green",
  failed: "red",
};

/** Lý do hoàn hay dùng, bấm chọn nhanh */
export const QUICK_REASONS = [
  "Món lỗi, khách trả lại",
  "Lên nhầm món",
  "Thu nhầm tiền",
  "Khách đổi ý, không dùng",
];
