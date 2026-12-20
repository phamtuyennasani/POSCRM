import "server-only";
import { ruleViolation } from "@/lib/errors";

// Đọc lúc chạy trên máy chủ. Thẻ ngân hàng (CARD), tiền cọc và điểm là các nghiệp vụ riêng.
export function walletFeatures() {
  return {
    debt: process.env.POS_CUSTOMER_DEBT_ENABLED === "true",
    prepaid: process.env.POS_PREPAID_CARD_ENABLED === "true",
  };
}

// Chỉ chặn giao dịch mới. Vẫn được hủy khoản thu cũ để hoàn đúng số dư gốc.
export function requireWalletAction(
  kind: "DEBT" | "REPAY" | "PREPAID" | "SELL" | "TOPUP" | "POINTS" | "DEPOSIT",
) {
  const features = walletFeatures();
  if ((kind === "DEBT" || kind === "REPAY") && !features.debt)
    throw ruleViolation("Chức năng công nợ khách hàng đang tắt.");
  if ((kind === "PREPAID" || kind === "SELL" || kind === "TOPUP") && !features.prepaid)
    throw ruleViolation("Chức năng thẻ trả trước đang tắt.");
}
