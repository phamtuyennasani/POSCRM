import { z } from "zod";
export const names = {
  SALE: "Thanh toán xong",
  BOOK: "Đặt bàn thành công",
  ARRIVE: "Nhận bàn",
  CANCEL_BOOK: "Hủy đặt bàn",
  DAY: "Báo cáo cuối ngày",
  VOID: "Hủy đơn",
  REFUND: "Hoàn tiền",
  LOW: "Tồn kho thấp",
  BACKUP: "Sao lưu lỗi",
  INVOICE: "Hóa đơn điện tử lỗi",
  BULK: "Tin theo nhóm",
};
export const samples: Record<keyof typeof names, string> = {
  SALE: "Cảm ơn {khách} đã dùng bữa. Hóa đơn {mã} có tổng thanh toán {tiền}.",
  BOOK: "Chào {khách}, quán đã giữ bàn lúc {giờ} cho {số khách} khách.",
  ARRIVE: "Chào mừng {khách} đến quán. Chúc bạn ngon miệng!",
  CANCEL_BOOK: "Quán đã hủy lượt đặt bàn lúc {giờ} của {khách}.",
  DAY: "Cuối ngày {ngày} có {đơn} hóa đơn. Doanh thu sau hoàn {tiền}.",
  VOID: "Đã hủy đơn {mã}.",
  REFUND: "Đã hoàn {tiền} theo phiếu {mã}.",
  LOW: "Nguyên liệu sắp hết {mã}.",
  BACKUP: "Sao lưu gặp lỗi. Kiểm tra hàng đợi {mã}.",
  INVOICE: "Phát hành hóa đơn gặp lỗi. Kiểm tra {mã}.",
  BULK: "Chào {khách}, ",
};
export const channel = z.enum(["ZALO", "SMS", "EMAIL"]);
export const messageInput = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("template"),
    event: z.enum(Object.keys(names) as (keyof typeof names)[]),
    channel,
    body: z.string().trim().min(1).max(1500),
    destination: z.string().trim().max(191).optional(),
    enabled: z.boolean(),
  }),
  z.object({
    op: z.literal("send"),
    channel: z.enum(["SMS", "EMAIL"]),
    body: z.string().trim().min(1).max(1500),
    customers: z.array(z.string().length(26)).max(200),
    group: z.string().length(26).optional(),
  }),
]);
export const ownerEvent = (k: string) =>
  ["DAY", "VOID", "REFUND", "LOW", "BACKUP", "INVOICE"].includes(k);
