import { z } from "zod";

// Đơn từ app giao đồ ăn (2.7, KE-HOACH 5.4 "Quy tắc đơn từ app giao đồ ăn"): phần dùng chung máy chủ
// và giao diện. Phép tính số phải nhận nằm ở một chỗ này.

export const APP_CODE_MAX = 50;

/** Mã đơn trên app: bỏ dấu #, khoảng trắng thừa, viết hoa, để "#gf-123" và "GF-123" là một mã. */
export function normalizeAppCode(raw: string): string {
  return raw.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim().toUpperCase();
}

export const appCodeSchema = z
  .string()
  .max(APP_CODE_MAX + 10)
  .transform(normalizeAppCode)
  .pipe(
    z
      .string()
      .min(1, "Nhập mã đơn trên app")
      .max(APP_CODE_MAX, `Mã đơn tối đa ${APP_CODE_MAX} ký tự`),
  );

export const appOrderSchema = z.object({
  channelId: z.string().length(26, "Chọn app"),
  appOrderCode: appCodeSchema,
});

/** % chiết khấu (phần vạn) và phí mỗi đơn đã chụp vào đơn lúc nhập. */
export interface AppTerms {
  commissionBp: number;
  feePerOrder: number;
}

export interface ReceivableAmounts {
  amount: number; // tiền ghi "app đối soát"
  commission: number;
  fee: number;
  net: number; // phải nhận
}

/** Phải nhận của một đơn = tiền app đối soát − chiết khấu − phí; không còn tiền thì không có phí. */
export function receivableOf(amount: number, terms: AppTerms): ReceivableAmounts {
  if (amount <= 0) return { amount: 0, commission: 0, fee: 0, net: 0 };
  const commission = Math.round((amount * terms.commissionBp) / 10000);
  const fee = terms.feePerOrder;
  return { amount, commission, fee, net: amount - commission - fee };
}

/**
 * Dòng trừ của một phiếu hoàn qua app: chênh lệch giữa số phải nhận sau và trước khi hoàn, nên cộng
 * mọi dòng của đơn luôn ra đúng số phải nhận trên phần tiền còn lại.
 */
export function refundReceivable(
  before: number,
  refund: number,
  terms: AppTerms,
): ReceivableAmounts {
  const a = receivableOf(before, terms);
  const b = receivableOf(before - refund, terms);
  return {
    amount: b.amount - a.amount,
    commission: b.commission - a.commission,
    fee: b.fee - a.fee,
    net: b.net - a.net,
  };
}

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ");

export const reconFilterSchema = z.object({
  from: daySchema.optional(),
  to: daySchema.optional(),
});

export const receiveSchema = z.object({
  channelId: z.string().length(26),
  /** Các dòng app đã trả: đơn và phiếu hoàn */
  lineIds: z.array(z.string().length(26)).min(1, "Chọn ít nhất một đơn app đã trả").max(20000),
  /** Số phải nhận đang hiện trên màn hình: khác máy chủ thì báo tải lại, không ghi nhầm */
  expected: z.number().int(),
  received: z.number().int().min(0, "Số tiền không hợp lệ").max(2_000_000_000),
  receivedDay: daySchema,
  note: z.string().trim().max(200).nullable().optional(),
});

export const voidReceiptSchema = z.object({
  reason: z.string().trim().min(1, "Nhập lý do hủy").max(200),
});

export interface ReconTotals extends ReceivableAmounts {
  orders: number; // số đơn thu đủ trong kỳ
  gross: number; // doanh thu theo giá kênh, chưa trừ hoàn tiền
  refunds: number; // tiền hoàn qua app (số dương)
  settled: number; // phần phải nhận của các dòng đã nhận
  remaining: number; // còn phải nhận
  openLines: number; // số đơn, phiếu hoàn chưa nhận
}

export interface ReconChannel extends ReconTotals {
  channelId: string;
  /** Chi nhánh có app này: mỗi chi nhánh khai app, chiết khấu và nhận tiền riêng */
  branchId: string;
  name: string;
  deleted: boolean;
  /** Đơn tài xế trả hết tại quầy: không nằm trong số phải nhận, chỉ đếm cho biết */
  counterPaid: number;
  /** Còn chưa nhận của các ngày trước kỳ đang xem */
  earlier: { net: number; lines: number; from: string } | null;
}

export interface ReceiptView {
  id: string;
  branchId: string;
  code: string;
  channelId: string;
  channel: string;
  dayFrom: string;
  dayTo: string;
  receivedDay: string;
  lineCount: number;
  expected: number;
  received: number;
  difference: number; // app chuyển − phải nhận
  note: string | null;
  by: string;
  at: string;
  voided: { by: string; at: string; reason: string } | null;
}

export interface ReconReport {
  from: string;
  to: string;
  today: string;
  channels: ReconChannel[];
  total: ReconTotals;
  earlier: { net: number; lines: number; from: string } | null;
  receipts: ReceiptView[]; // các lần nhận có đơn trong kỳ, hoặc nhận trong kỳ
  hasAppChannel: boolean;
}

export interface ReconLine extends ReceivableAmounts {
  id: string;
  branchId: string;
  kind: "ORDER" | "REFUND";
  channel: string;
  orderId: string;
  orderCode: string;
  appOrderCode: string;
  refundCode: string | null;
  businessDay: string;
  at: string;
  commissionBp: number;
  receipt: { id: string; code: string } | null;
}

export interface ReconLines {
  channelId: string;
  name: string;
  from: string;
  to: string;
  lines: ReconLine[];
}
