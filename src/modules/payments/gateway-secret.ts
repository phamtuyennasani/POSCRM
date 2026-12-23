import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

// SePay ký từng gói bằng khóa chung (HMAC) nên máy chủ phải đọc lại được khóa, không lưu dạng băm như
// Pay2S. Khóa được mã hóa bằng APP_SECRET nằm ngoài cơ sở dữ liệu: lộ bản sao lưu vẫn không lộ khóa.
const key = (branchId: string) =>
  Buffer.from(hkdfSync("sha256", env().APP_SECRET, branchId, "poscrm.gateway.sepay.v1", 32));

export function sealSecret(branchId: string, text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(branchId), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

/** Trả null khi chưa có khóa hoặc APP_SECRET đã đổi: chủ quán dán lại khóa, không làm hỏng trang cài đặt. */
export function openSecret(branchId: string, sealed: string | null) {
  if (!sealed) return null;
  try {
    const data = Buffer.from(sealed, "base64");
    const cipher = createDecipheriv("aes-256-gcm", key(branchId), data.subarray(0, 12), {
      authTagLength: 16,
    });
    cipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
