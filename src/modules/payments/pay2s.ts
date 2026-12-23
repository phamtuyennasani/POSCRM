import "server-only";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { hashToken } from "@/modules/auth/session";
import { openGateway, wholeAmount, type Packet } from "./incoming";

// Pay2S báo tiền về (5.6.6). Dùng "Webhook giao dịch" của Pay2S: mỗi giao dịch của tài khoản đã liên kết
// được gửi tới máy chủ của quán, kèm mã bí mật của webhook ở tiêu đề `Authorization: Bearer`.
// Tài liệu: https://developer.pay2s.vn/docs/webhook/tai-lieu-ky-thuat/ (đọc ngày 23/12/2026).

/** Kết nối đúng chi nhánh và đúng mã bí mật; sai ở đâu cũng trả null để người dò không biết sai chỗ nào. */
export async function pay2sSender(branchCode: string | null, authorization: string | null) {
  const token = /^Bearer (\S{1,500})$/i.exec(authorization ?? "")?.[1];
  if (!token) return null;
  const link = await openGateway("PAY2S", branchCode);
  if (!link?.tokenHash) return null;
  const given = Buffer.from(hashToken(token), "hex");
  return timingSafeEqual(given, Buffer.from(link.tokenHash, "hex")) ? link : null;
}

// Tên trường theo trang "Tài liệu kỹ thuật Webhook". Trường khác (paymentCode, extraData, TID...) là tùy
// chọn, tài liệu dặn không được từ chối giao dịch vì thiếu chúng nên phần mềm không dựa vào.
const transfer = z.object({
  id: z.union([z.number().int(), z.string().trim().min(1).max(100)]).transform(String),
  transactionNumber: z.string().trim().max(100).nullish(),
  accountNumber: z.string().trim().max(40).nullish(),
  content: z.string().max(5000).nullish(),
  transferAmount: wholeAmount,
});
const body = z.object({ transactions: z.array(z.unknown()).max(500) });

/** Các giao dịch trong gói; null khi gói không đúng dạng. */
export function pay2sPackets(json: unknown): Packet[] | null {
  const parsed = body.safeParse(json);
  return parsed.success ? parsed.data.transactions.map(read) : null;
}
function read(item: unknown): Packet {
  const type = (item as { transferType?: unknown } | null)?.transferType;
  const side = typeof type === "string" ? type.trim().toUpperCase() : "";
  if (side === "OUT") return "out";
  const t = transfer.safeParse(item);
  if (!t.success || side !== "IN") return "bad";
  return {
    id: t.data.id,
    account: t.data.accountNumber ?? "",
    bankRef: t.data.transactionNumber || null,
    memo: t.data.content ?? "",
    amount: t.data.transferAmount,
  };
}
