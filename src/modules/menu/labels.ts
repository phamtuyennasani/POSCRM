// Nhãn tiếng Việt cho thực đơn, dùng chung máy chủ và giao diện.

export const TAX_RATE_CODES = ["DEFAULT", "R10", "R8", "R5", "R0", "EXEMPT"] as const;
export type TaxRateCodeValue = (typeof TAX_RATE_CODES)[number];

export const TAX_RATE_LABELS: Record<TaxRateCodeValue, string> = {
  DEFAULT: "Theo cài đặt chung",
  R10: "10%",
  R8: "8%",
  R5: "5%",
  R0: "0%",
  EXEMPT: "Không chịu thuế",
};

/** Thuế suất theo phần nghìn (basis point /100): 10% → 1000. null là không chịu thuế. */
export const TAX_RATE_BP: Record<Exclude<TaxRateCodeValue, "DEFAULT">, number | null> = {
  R10: 1000,
  R8: 800,
  R5: 500,
  R0: 0,
  EXEMPT: null,
};

export const PRODUCT_KIND_LABELS = {
  NORMAL: "Món thường",
  COMBO: "Combo",
  TIMED: "Tính giờ",
  BUFFET_TICKET: "Vé buffet",
} as const;

export const UNITS = [
  "phần",
  "đĩa",
  "bát",
  "nồi",
  "con",
  "kg",
  "chai",
  "lon",
  "ly",
  "cốc",
  "suất",
  "set",
];
