import { localParts, DEFAULT_TIMEZONE } from "./business-day";
import { QTY_SCALE, type Milli } from "./quantity";

// Định dạng kiểu Việt Nam (0.8.2): 1.031.000đ, 1,35 kg, 14/12/2026 11:42.

const vnd = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

/** 1031000 → "1.031.000" */
export function formatMoney(amount: number): string {
  // Đổi dấu khoản khấu trừ bằng 0 có thể tạo ra -0 trong JavaScript.
  return amount === 0 ? "0" : vnd.format(amount);
}

/** 1031000 → "1.031.000đ" */
export function formatVnd(amount: number): string {
  return `${formatMoney(amount)}đ`;
}

/** Số tiền có dấu: +19.700, −100 */
export function formatSigned(amount: number): string {
  if (amount === 0) return "0";
  return `${amount > 0 ? "+" : "−"}${vnd.format(Math.abs(amount))}`;
}

/** 1350 (phần nghìn) → "1,35"; 2000 → "2" */
export function formatQty(milli: Milli): string {
  const negative = milli < 0;
  const abs = Math.abs(milli);
  const int = Math.floor(abs / QTY_SCALE);
  const frac = String(abs % QTY_SCALE)
    .padStart(3, "0")
    .replace(/0+$/, "");
  const s = frac ? `${vnd.format(int)},${frac}` : vnd.format(int);
  return negative ? `−${s}` : s;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function formatTime(at: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(new Date(at), timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function formatDate(at: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(new Date(at), timeZone);
  return `${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

export function formatShortDate(at: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(new Date(at), timeZone);
  return `${pad(p.day)}/${pad(p.month)}`;
}

export function formatDateTime(at: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  return `${formatDate(at, timeZone)} ${formatTime(at, timeZone)}`;
}

const WEEKDAY_VI = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

export function formatWeekdayDate(at: Date | string, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(new Date(at), timeZone);
  return `${WEEKDAY_VI[p.weekday]}, ${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

/** "2026-12-14" → "14/12/2026" */
export function formatDayKey(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

/** Số phút → "52′", "1g05′" */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${Math.max(0, Math.floor(minutes))}′`;
  const h = Math.floor(minutes / 60);
  const m = Math.floor(minutes % 60);
  return `${h}g${pad(m)}′`;
}

/** Khoảng thời gian viết trong câu: "45 phút", "3 giờ", "5 giờ 06 phút", "3 ngày 23 giờ". */
export function formatSpan(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(m / 60);
  const rest = (n: number, unit: string) => (n ? ` ${String(n).padStart(2, "0")} ${unit}` : "");
  if (hours >= 24) {
    const left = hours % 24;
    return `${Math.floor(hours / 24)} ngày${left ? ` ${left} giờ` : ""}`;
  }
  return hours ? `${hours} giờ${rest(m % 60, "phút")}` : `${m} phút`;
}

export function greeting(at: Date, timeZone = DEFAULT_TIMEZONE): string {
  const h = localParts(at, timeZone).hour;
  if (h < 11) return "Chào buổi sáng";
  if (h < 14) return "Chào buổi trưa";
  if (h < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}
