// Thư viện tiền (0.2.4, KE-HOACH mục 4 nguyên tắc 1).
// Tiền luôn là số nguyên đồng Việt Nam. Mọi phép tính trả về số nguyên.

export type Money = number;

export class MoneyError extends Error {}

export function assertMoney(value: number, label = "Số tiền"): Money {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} phải là số nguyên đồng, nhận được ${value}`);
  }
  return value;
}

export function sum(values: readonly Money[]): Money {
  let total = 0;
  for (const v of values) total += assertMoney(v);
  return total;
}

export function add(a: Money, b: Money): Money {
  return assertMoney(a) + assertMoney(b);
}

export function sub(a: Money, b: Money): Money {
  return assertMoney(a) - assertMoney(b);
}

/** Làm tròn nửa lên, đối xứng với số âm: 0,5 → 1; −0,5 → −1. */
export function roundHalfUp(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * Nhân tiền với một tỷ lệ phân số (tử/mẫu) rồi làm tròn tới đồng.
 * Dùng số nguyên lớn để không sai số khi nhân.
 */
export function mulRatio(amount: Money, numerator: number, denominator: number): Money {
  assertMoney(amount);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0) {
    throw new MoneyError("Tỷ lệ phải là phân số nguyên, mẫu số khác 0");
  }
  const a = BigInt(amount) * BigInt(numerator);
  const d = BigInt(denominator);
  return divRoundHalfUp(a, d);
}

/** Chia số nguyên lớn và làm tròn nửa lên (đối xứng). */
export function divRoundHalfUp(a: bigint, d: bigint): number {
  const negative = a < BigInt(0) !== d < BigInt(0);
  const absA = a < BigInt(0) ? -a : a;
  const absD = d < BigInt(0) ? -d : d;
  let q = absA / absD;
  const r = absA % absD;
  if (r * BigInt(2) >= absD) q += BigInt(1);
  const n = Number(negative ? -q : q);
  return n === 0 ? 0 : n; // tránh −0
}

/** Phần trăm dạng số thập phân tối đa 2 chữ số (ví dụ 5 hoặc 7.5) nhân với tiền. */
export function percentOf(amount: Money, percent: number): Money {
  const basisPoints = Math.round(percent * 100); // 7.5% → 750 phần vạn
  return mulRatio(amount, basisPoints, 10000);
}

/**
 * Làm tròn tổng tiền tới bội số `step` (ví dụ 1000đ).
 * mode: "nearest" gần nhất, "up" lên, "down" xuống.
 */
export function roundTo(
  amount: Money,
  step: number,
  mode: "nearest" | "up" | "down" = "nearest",
): Money {
  assertMoney(amount);
  if (step <= 1) return amount;
  const lower = Math.floor(amount / step) * step;
  if (lower === amount) return amount;
  if (mode === "down") return lower;
  if (mode === "up") return lower + step;
  const rest = amount - lower;
  return rest * 2 >= step ? lower + step : lower;
}

/**
 * Chia một số tiền thành n phần nguyên, phần dư dồn vào các phần đầu.
 * Tổng các phần luôn bằng số ban đầu (dùng cho chia đều theo đầu người).
 */
export function splitEven(amount: Money, parts: number): Money[] {
  assertMoney(amount);
  if (!Number.isInteger(parts) || parts < 1)
    throw new MoneyError("Số phần phải là số nguyên dương");
  const base = Math.floor(amount / parts);
  let rest = amount - base * parts;
  return Array.from({ length: parts }, () => {
    if (rest > 0) {
      rest -= 1;
      return base + 1;
    }
    return base;
  });
}

/**
 * Phân bổ một số tiền theo trọng số, tổng các phần bằng đúng số ban đầu
 * (phương pháp phần dư lớn nhất).
 */
export function allocate(amount: Money, weights: readonly number[]): Money[] {
  assertMoney(amount);
  const total = weights.reduce((s, w) => s + w, 0);
  if (weights.length === 0) return [];
  if (total === 0) return weights.map((_, i) => (i === 0 ? amount : 0));
  const raw = weights.map((w) => (amount * w) / total);
  const floors = raw.map((r) => Math.floor(r));
  let rest = amount - floors.reduce((s, v) => s + v, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (rest <= 0) break;
    floors[i] += 1;
    rest -= 1;
  }
  return floors;
}
