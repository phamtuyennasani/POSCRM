// Hạn gửi hóa đơn điện tử (2.1.6, KE-HOACH 5.5): "trong ngày lập" hoặc "ngày làm việc tiếp theo".
// Hàm thuần, dùng chung cho máy chủ và giao diện.
import { tzOffsetMinutes } from "@/lib/business-day";

export type DeadlineRule = "same-day" | "next-working-day";
export type DeadlineState = "ok" | "soon" | "overdue";

/** Ngày dương lịch (YYYY-MM-DD) theo múi giờ của quán. */
function localDay(at: Date, timeZone: string): string {
  const local = new Date(at.getTime() + tzOffsetMinutes(at, timeZone) * 60_000);
  return local.toISOString().slice(0, 10);
}

/** 23:59:59.999 của ngày `day` theo múi giờ của quán. */
function endOfDay(day: string, timeZone: string): Date {
  const guess = new Date(`${day}T23:59:59.999Z`);
  return new Date(guess.getTime() - tzOffsetMinutes(guess, timeZone) * 60_000);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function einvoiceDeadline(issuedAt: Date, rule: DeadlineRule, timeZone: string): Date {
  let day = localDay(issuedAt, timeZone);
  if (rule === "next-working-day") {
    do day = addDays(day, 1);
    while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()));
  }
  return endOfDay(day, timeZone);
}

export function deadlineState(deadline: Date, now: Date, warnHours: number): DeadlineState {
  const left = deadline.getTime() - now.getTime();
  if (left < 0) return "overdue";
  return left <= warnHours * 3_600_000 ? "soon" : "ok";
}

/** "còn 2 giờ", "còn 25 phút", "quá hạn 3 giờ" */
export function deadlineText(deadline: Date, now: Date): string {
  const ms = deadline.getTime() - now.getTime();
  const abs = Math.abs(ms);
  const text =
    abs >= 3_600_000
      ? `${Math.floor(abs / 3_600_000)} giờ`
      : `${Math.max(1, Math.floor(abs / 60_000))} phút`;
  return ms < 0 ? `quá hạn ${text}` : `còn ${text}`;
}
