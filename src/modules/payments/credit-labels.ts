import { formatMoney } from "@/lib/format";

// Vì sao một khoản tiền về chưa tự ghi thu được. Dùng chung cho máy chủ và màn thu ngân.
export const CREDIT_REASONS = {
  NO_CODE: "Nội dung không có mã đơn",
  MANY: "Nội dung có nhiều mã đơn",
  NO_BRANCH: "Nội dung thiếu mã chi nhánh, kiểm tra đúng đơn rồi mới ghi thu",
  OTHER_BRANCH: "Nội dung ghi mã của chi nhánh khác",
  NO_ORDER: "Không có đơn mang mã trong nội dung",
  PAID: "Đơn đã thu xong trước khi tiền về",
  CANCELLED: "Đơn đã hủy",
  MERGED: "Đơn đã ghép vào đơn khác",
  APP: "Đơn của app giao đồ ăn, không thu bằng mã này",
  SHORT: "Khách chuyển thiếu",
  OVER: "Khách chuyển thừa",
  VOIDED: "Khoản thu trước đó đã bị hủy",
} as const;
export type CreditReason = keyof typeof CREDIT_REASONS;

export const creditReasonText = (reason: string | null) =>
  reason && reason in CREDIT_REASONS ? CREDIT_REASONS[reason as CreditReason] : null;

/** Câu nói rõ sẽ ghi bao nhiêu, còn thiếu hay thừa bao nhiêu. Dùng cho nút, hộp hỏi lại. */
export function creditPlan(amount: number, due: number) {
  const collect = Math.min(amount, due);
  const extra = amount - collect;
  return {
    collect,
    extra,
    left: due - collect,
    result:
      extra > 0
        ? `Khách chuyển thừa ${formatMoney(extra)}đ, quán trả lại khách.`
        : due > collect
          ? `Đơn còn phải thu ${formatMoney(due - collect)}đ.`
          : "Thu đủ, đơn hoàn tất.",
  };
}
