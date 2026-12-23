import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { openSecret } from "./gateway-secret";
import { openGateway, wholeAmount, type Packet } from "./incoming";

// SePay báo tiền về (5.6.9). Dùng "Webhooks" của SePay, xác thực bằng HMAC-SHA256 là cách SePay khuyên
// dùng: chữ ký tính trên giờ gửi và nguyên văn gói tin, nên gói bị sửa hoặc gửi lại sau 5 phút là sai.
// Tài liệu: https://developer.sepay.vn/vi/sepay-webhooks (trang Tích hợp webhook, Xác thực, Xử lý lỗi;
// đọc ngày 23/12/2026).

const MAX_SKEW = 300; // giây, theo tài liệu

/** Kiểm tra giờ gửi và chữ ký `sha256=HMAC(khóa, "{giờ}.{nguyên văn}")`. */
export function sepaySigned(
  secret: string,
  timestamp: string | null,
  signature: string | null,
  bytes: Buffer,
  now = Date.now(),
) {
  if (!timestamp || !/^\d{10}$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_SKEW) return false;
  const given = /^sha256=([0-9a-f]{64})$/i.exec(signature ?? "")?.[1];
  if (!given) return false;
  const right = createHmac("sha256", secret).update(`${timestamp}.`).update(bytes).digest();
  return timingSafeEqual(Buffer.from(given, "hex"), right);
}

/** Kết nối của chi nhánh kèm khóa ký; null khi chưa bật hoặc khóa không còn đọc được. */
export async function sepayGateway(branchCode: string | null) {
  const link = await openGateway("SEPAY", branchCode);
  const secret = link && openSecret(link.branchId, link.secret);
  return secret ? { link, secret } : null;
}

const text = (max: number) => z.string().trim().max(max).nullish();
// Theo bảng "Payload" ở trang Tích hợp webhook. `code` chỉ có khi chủ quán khai cấu trúc mã trên SePay,
// `accumulated` là số dư: phần mềm không dùng nên không đòi.
const transfer = z.object({
  id: z.union([z.number().int(), z.string().regex(/^\d{1,20}$/)]).transform(String),
  accountNumber: z.string().trim().min(1).max(40),
  subAccount: text(100),
  content: z.string().max(5000).nullish(),
  transferType: z.enum(["in", "out"]),
  transferAmount: wholeAmount,
  referenceCode: text(100),
});

/** SePay gửi mỗi gói một giao dịch, không nằm trong danh sách như Pay2S. */
export function sepayPacket(json: unknown): Packet {
  const t = transfer.safeParse(json);
  if (!t.success) return "bad";
  const { data } = t;
  // Nút "Gửi thử" của SePay gửi gói mẫu với mã 0, không phải tiền thật
  if (/^0+$/.test(data.id)) return "test";
  if (data.transferType === "out") return "out";
  return {
    id: data.id,
    account: data.accountNumber,
    virtual: data.subAccount ?? undefined,
    bankRef: data.referenceCode || null,
    memo: data.content ?? "",
    amount: data.transferAmount,
  };
}
