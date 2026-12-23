// Nội dung chuyển khoản (1B.3.5, 5.6.6). Hàm thuần, dùng cho lúc tạo mã QR và lúc đọc lại nội dung
// ngân hàng báo về. Khi có cổng báo tiền về, nội dung có mã chi nhánh đứng trước mã đơn ("CN1DH000123")
// vì các chi nhánh đánh số đơn riêng, chi nhánh nào cũng có thể có DH-000123.
import { removeDiacritics } from "@/lib/text";
import { transferContent } from "./vietqr";

/** Mã chi nhánh như khi nằm trong nội dung chuyển khoản: chỉ còn chữ và số. */
export const memoPrefix = (branchCode: string) => transferContent(branchCode).replace(/ /g, "");

export const transferMemo = (prefix: string, orderCode: string) =>
  transferContent(prefix + orderCode);

export interface MemoCode {
  prefix: string | null; // mã chi nhánh đọc được; null khi nội dung chỉ có mã đơn
  orderCode: string; // "DH-000123"
}

/**
 * Các mã đơn có trong nội dung ngân hàng báo về. Ngân hàng hay chèn thêm chữ ở trước và sau, ví dụ
 * "MBVCB.8123.CN1DH000123.CT tu 0123". Chữ dính liền trước mã đơn mà không phải mã chi nhánh nào thì
 * không đoán, để người xem quyết định.
 */
export function memoCodes(memo: string, prefixes: string[]): MemoCode[] {
  const known = new Set(prefixes);
  const text = plain(memo);
  const found = new Map<string, MemoCode>();
  for (const m of text.matchAll(/([A-Z0-9]*)DH ?(\d{6,20})(?!\d)/g)) {
    const before = text.slice(0, m.index).trimEnd().split(" ").at(-1) ?? "";
    const prefix = m[1] || (known.has(before) ? before : "");
    if (prefix && !known.has(prefix)) continue;
    const orderCode = `DH-${m[2]}`;
    found.set(prefix + orderCode, { prefix: prefix || null, orderCode });
  }
  return [...found.values()];
}

const plain = (memo: string) =>
  removeDiacritics(memo.slice(0, 500))
    .toUpperCase()
    // Chữ SePay đòi với VietinBank, có ngân hàng bỏ dấu cách nên dính liền mã chi nhánh
    .replace(/SEVQR/g, " ")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** Hai tin báo cùng một lần chuyển tiền thì giống nhau ở mã đơn; không có mã đơn thì so cả câu. */
export const memoKey = (memo: string, prefixes: string[]) =>
  memoCodes(memo, prefixes)
    .map((c) => `${c.prefix ?? ""}:${c.orderCode}`)
    .sort()
    .join() || plain(memo);
