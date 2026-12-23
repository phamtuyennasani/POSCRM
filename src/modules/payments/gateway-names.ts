// Các cổng báo tiền về mà chủ quán bật tắt được (5.6.6, 5.6.9). Dùng chung cho máy chủ và màn hình.
export const GATEWAYS = { PAY2S: "Pay2S", SEPAY: "SePay" } as const;
export type Gateway = keyof typeof GATEWAYS;
export const GATEWAY_IDS = ["PAY2S", "SEPAY"] as const satisfies Gateway[];

const VIETINBANK = "970415";

/**
 * Chữ ngân hàng đòi phải có trong nội dung thì cổng mới nhận được tin. SePay ghi rõ: tài khoản VietinBank
 * cá nhân và hộ kinh doanh thiếu chữ SEVQR là không báo. Tài khoản doanh nghiệp có thêm chữ này cũng không sao.
 */
export const memoLead = (gateway: Gateway, bankBin: string) =>
  gateway === "SEPAY" && bankBin === VIETINBANK ? "SEVQR " : "";

// Theo trang Tài khoản ngân hàng của SePay
const VIRTUAL_ONLY: Record<string, string> = {
  "970418": "BIDV cá nhân và hộ kinh doanh",
  "970426": "MSB",
  "970436": "Vietcombank",
  "970448": "OCB",
  "970452": "KienlongBank",
};

/** Tên loại tài khoản mà cổng chỉ báo tiền vào tài khoản ảo (VA), không báo tiền vào số chính; không phải thì null. */
export const virtualOnly = (gateway: Gateway, bankBin: string) =>
  gateway === "SEPAY" ? (VIRTUAL_ONLY[bankBin] ?? null) : null;
