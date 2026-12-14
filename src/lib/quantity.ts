import { divRoundHalfUp, type Money, assertMoney } from "./money";

// Thư viện số lượng (0.2.5): số thập phân 3 chữ số (DECIMAL(10,3)).
// Bên trong lưu dạng số nguyên "phần nghìn" (milli) để không sai số.

export type Milli = number;

export const QTY_SCALE = 1000;
export const QTY_MAX = 9_999_999_999; // DECIMAL(10,3): 7 chữ số trước dấu phẩy

export class QuantityError extends Error {}

/** Đọc số lượng từ số, chuỗi ("1.35", "1,35") hoặc Decimal của Prisma. */
export function toMilli(value: number | string | { toString(): string }): Milli {
  const text = String(typeof value === "number" ? value : value.toString())
    .trim()
    .replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new QuantityError(`Số lượng không hợp lệ: ${text}`);
  const negative = text.startsWith("-");
  const [intPart, fracPart = ""] = text.replace("-", "").split(".");
  if (fracPart.length > 3 && /[1-9]/.test(fracPart.slice(3))) {
    throw new QuantityError("Số lượng chỉ được tối đa 3 chữ số sau dấu phẩy");
  }
  const milli = Number(intPart) * QTY_SCALE + Number((fracPart + "000").slice(0, 3));
  if (milli > QTY_MAX) throw new QuantityError("Số lượng quá lớn");
  return negative ? -milli : milli;
}

/** Chuỗi để lưu vào cột DECIMAL(10,3), ví dụ 1350 → "1.350". */
export function milliToDecimalString(milli: Milli): string {
  const negative = milli < 0;
  const abs = Math.abs(milli);
  const s = `${Math.floor(abs / QTY_SCALE)}.${String(abs % QTY_SCALE).padStart(3, "0")}`;
  return negative ? `-${s}` : s;
}

export function milliToNumber(milli: Milli): number {
  return milli / QTY_SCALE;
}

/** Thành tiền = đơn giá × số lượng, làm tròn tới đồng (nửa lên). */
export function lineAmount(unitPrice: Money, qty: Milli): Money {
  assertMoney(unitPrice, "Đơn giá");
  if (!Number.isSafeInteger(qty)) throw new QuantityError("Số lượng phải là số phần nghìn nguyên");
  return divRoundHalfUp(BigInt(unitPrice) * BigInt(qty), BigInt(QTY_SCALE));
}

export function isWhole(qty: Milli): boolean {
  return qty % QTY_SCALE === 0;
}
