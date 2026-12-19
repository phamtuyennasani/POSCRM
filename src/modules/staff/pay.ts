import { mulRatio } from "@/lib/money";
import { z } from "zod";
export const day = z.iso.date();
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const money = z.int().min(0).max(2_000_000_000);
export const target = z.object({
  kind: z.enum(["PRODUCT", "CATEGORY"]),
  id: z.string().length(26),
  amount: money,
});
export const contract = z.object({
  basis: z.enum(["SHIFT", "HOUR", "DAY", "FIXED"]),
  rate: money,
  overtimeBp: z.int().min(0).max(50000).default(15000),
  extra: money.default(0),
  deduction: money.default(0),
  bonusBp: z.int().min(0).max(10000).default(0),
  targets: z.array(target).max(200).default([]),
});
export type Contract = z.infer<typeof contract>;
export const basisLabels = {
  SHIFT: "Theo ca",
  HOUR: "Theo giờ",
  DAY: "Theo ngày",
  FIXED: "Cố định",
};
export function minutes(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
export function hhmm(m: number | null | undefined) {
  if (m == null) return "—";
  const n = (m + 1440) % 1440;
  return [Math.floor(n / 60), n % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
type Shift = { start: number; end: number; breakMin: number };
type Sheet = { arrived: number | null; departed: number | null; status: string; fine: number };
export type Work = { day: string; shift: Shift; sheet: Sheet | null };
export function attendance({ shift: s, sheet: t }: Work) {
  const planned = s.end - s.start - s.breakMin;
  const present = t?.status === "WORK" && t.arrived !== null;
  const completed = present && t.departed !== null;
  const late = present ? Math.max(0, t.arrived! - s.start) : 0;
  const early = completed ? Math.max(0, s.end - t.departed!) : 0;
  const regular =
    t?.status === "PAID" ? planned : completed ? Math.max(0, planned - early - late) : 0;
  const overtime = completed ? Math.max(0, t.departed! - Math.max(s.end, t.arrived!)) : 0;
  return {
    planned,
    regular,
    late,
    early,
    overtime,
    paid: t?.status === "PAID" || !!(completed && (regular || overtime)),
    fine: t?.fine ?? 0,
  };
}
export function earnings(
  c: Contract,
  work: Work[],
  sales: number,
  commission: number,
  advance: number,
) {
  const rows = work.map(attendance);
  const days = new Set(work.filter((_, i) => rows[i].paid).map((r) => r.day)).size;
  const shifts = rows.filter((r) => r.paid).length;
  const sum = (key: "regular" | "overtime" | "fine" | "late" | "early") =>
    rows.reduce((s, r) => s + r[key], 0);
  const regular = sum("regular"),
    overtime = sum("overtime"),
    fine = sum("fine");
  const base =
    c.basis === "HOUR"
      ? mulRatio(c.rate, regular, 60)
      : c.basis === "SHIFT"
        ? c.rate * shifts
        : c.basis === "DAY"
          ? c.rate * days
          : c.rate;
  // Ca theo giờ lấy đơn giá đã đặt. Ngày quy ước 8 giờ, kỳ cố định quy đổi 26 ngày.
  const overtimePay = rows.reduce(
    (n, r) =>
      n +
      mulRatio(
        c.rate,
        r.overtime * c.overtimeBp,
        10000 *
          (c.basis === "HOUR"
            ? 60
            : c.basis === "SHIFT"
              ? r.planned
              : c.basis === "DAY"
                ? 480
                : 26 * 480),
      ),
    0,
  );
  const bonus = mulRatio(sales, c.bonusBp, 10000);
  const gross = base + overtimePay + c.extra + bonus + commission - c.deduction - fine;
  return {
    basis: c.basis,
    rate: c.rate,
    days,
    shifts,
    regular,
    overtime,
    late: sum("late"),
    early: sum("early"),
    base,
    overtimePay,
    extra: c.extra,
    deduction: c.deduction,
    bonus,
    commission,
    sales,
    fine,
    gross,
    advance,
    net: gross - advance,
  };
}
export function itemCommission(
  targets: Contract["targets"],
  productId: string | null,
  categoryId: string | undefined,
  milli: number,
) {
  const t =
    targets.find((t) => t.kind === "PRODUCT" && t.id === productId) ??
    targets.find((t) => t.kind === "CATEGORY" && t.id === categoryId);
  return t ? mulRatio(t.amount, milli, 1000) : 0;
}
