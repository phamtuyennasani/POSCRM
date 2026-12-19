import { foreignText } from "@/modules/extensions/currency";
// Tên khoản thu, loại thẻ: dùng chung máy chủ, bản in và màn thu ngân.

export type MethodKind = "CASH" | "BANK" | "CARD" | "APP";

export const CARD_TYPES = ["Napas", "Visa", "Mastercard", "JCB", "Thẻ khác"] as const;

/** Tên khoản thu in trên hóa đơn và hiện trên màn thu ngân. */
export function paymentLabel(p: {
  methodName: string;
  originalAmount?: number | null;
  currency?: string;
  exchangeRate?: unknown;
  kind: MethodKind | string;
  cardType?: string | null;
  cardLast4?: string | null;
}) {
  if (p.kind === "CASH" && p.currency && p.currency !== "VND" && p.originalAmount)
    return (
      foreignText(p.originalAmount, p.currency) +
      " × " +
      Number(p.exchangeRate).toLocaleString("vi-VN", { maximumFractionDigits: 6 })
    );
  if (p.kind !== "CARD") return p.methodName;
  const card = [
    p.cardType && p.cardType !== "Thẻ khác" ? p.cardType : null,
    p.cardLast4 ? `·${p.cardLast4}` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return card ? `${p.methodName} ${card}` : p.methodName;
}
