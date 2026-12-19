import { z } from "zod";
const pos = z.int().min(1).max(12);
export const layoutSchema = z
  .object({
    prefix: z.string().regex(/^\d{1,8}$/),
    product: pos,
    digits: pos,
    weight: pos,
    length: pos,
  })
  .refine((d) => {
    const positions = [
      ...Array.from({ length: d.prefix.length }, (_, i) => i + 1),
      ...Array.from({ length: d.digits }, (_, i) => d.product + i),
      ...Array.from({ length: d.length }, (_, i) => d.weight + i),
    ];
    return Math.max(...positions) <= 12 && new Set(positions).size === positions.length;
  }, "Vị trí mã hàng, khối lượng và tiền tố phải riêng biệt trong 12 chữ số đầu");
export type Layout = z.infer<typeof layoutSchema>;
export const sample: Layout = { prefix: "21", product: 3, digits: 5, weight: 8, length: 5 };
export function checkDigit(first: string) {
  return (
    (10 - (Array.from(first).reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10
  );
}
export function valid(code: string) {
  return /^\d{13}$/.test(code) && checkDigit(code.slice(0, 12)) === Number(code[12]);
}
export function encodeLabel(l: Layout, product: string, grams: number) {
  if (
    !/^\d+$/.test(product) ||
    product.length > l.digits ||
    !Number.isSafeInteger(grams) ||
    grams <= 0 ||
    String(grams).length > l.length
  )
    return "";
  const a = l.prefix.padEnd(12, "0").split("");
  a.splice(l.product - 1, l.digits, ...product.padStart(l.digits, "0"));
  a.splice(l.weight - 1, l.length, ...String(grams).padStart(l.length, "0"));
  return a.join("") + checkDigit(a.join(""));
}
export function decodeLabel(l: Layout, raw: string) {
  if (!valid(raw) || !raw.startsWith(l.prefix)) return null;
  const product = raw.slice(l.product - 1, l.product - 1 + l.digits);
  const grams = Number(raw.slice(l.weight - 1, l.weight - 1 + l.length));
  return encodeLabel(l, product, grams) === raw ? { product, grams } : null;
}
const left = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
const parity = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];
export function bars(code: string) {
  if (!valid(code)) return "";
  const right = (n: number) => [...left[n]].map((b) => (b === "0" ? "1" : "0")).join("");
  let bits = "101";
  for (let i = 1; i <= 6; i++) {
    const n = Number(code[i]);
    bits += parity[Number(code[0])][i - 1] === "L" ? left[n] : [...right(n)].reverse().join("");
  }
  return bits + "01010" + [...code.slice(7)].map((c) => right(Number(c))).join("") + "101";
}
