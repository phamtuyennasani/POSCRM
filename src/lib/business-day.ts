// Ngày bán hàng (0.5.3): báo cáo cắt theo giờ đóng cửa của quán, không cắt lúc 0 giờ.
// Ví dụ giờ cắt 04:00: đơn lúc 01:30 sáng 15/12 thuộc ngày bán hàng 14/12.

export const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Chủ nhật
}

const partsCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string) {
  let f = partsCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    partsCache.set(timeZone, f);
  }
  return f;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function localParts(at: Date, timeZone = DEFAULT_TIMEZONE): LocalParts {
  const map: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(at)) map[p.type] = p.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAYS.indexOf(map.weekday),
  };
}

export function parseCutoff(cutoff: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(cutoff.trim());
  if (!m) throw new Error(`Giờ cắt ngày không hợp lệ: ${cutoff}`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) throw new Error(`Giờ cắt ngày không hợp lệ: ${cutoff}`);
  return { hour, minute };
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Ngày bán hàng dạng "YYYY-MM-DD" của một thời điểm. */
export function businessDay(at: Date, cutoff = "04:00", timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(at, timeZone);
  const c = parseCutoff(cutoff);
  let { year, month, day } = p;
  if (p.hour * 60 + p.minute < c.hour * 60 + c.minute) {
    // Trước giờ cắt: thuộc ngày hôm trước. Dùng Date UTC chỉ để lùi một ngày theo lịch.
    const d = new Date(Date.UTC(year, month - 1, day));
    d.setUTCDate(d.getUTCDate() - 1);
    year = d.getUTCFullYear();
    month = d.getUTCMonth() + 1;
    day = d.getUTCDate();
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Mã kỳ cho bộ đếm theo ngày: "20261214". */
export function dayKey(day: string): string {
  return day.replaceAll("-", "");
}

/**
 * Khoảng thời gian thực [bắt đầu, kết thúc) của một ngày bán hàng, dùng để lọc báo cáo.
 * Tính theo độ lệch múi giờ tại thời điểm đó (Việt Nam không đổi giờ mùa hè).
 */
export function businessDayRange(day: string, cutoff = "04:00", timeZone = DEFAULT_TIMEZONE) {
  const [y, m, d] = day.split("-").map(Number);
  const c = parseCutoff(cutoff);
  const guess = new Date(Date.UTC(y, m - 1, d, c.hour, c.minute));
  const offsetMin = tzOffsetMinutes(guess, timeZone);
  const start = new Date(guess.getTime() - offsetMin * 60_000);
  const end = new Date(start.getTime() + 24 * 60 * 60_000);
  return { start, end };
}

/** Độ lệch (phút) của múi giờ so với UTC tại một thời điểm. */
export function tzOffsetMinutes(at: Date, timeZone = DEFAULT_TIMEZONE): number {
  const p = localParts(at, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** "HH:mm" có nằm trong khoảng [from, to] không (hỗ trợ khoảng qua nửa đêm). */
export function isWithinTimeWindow(
  at: Date,
  from: string,
  to: string,
  timeZone = DEFAULT_TIMEZONE,
) {
  const p = localParts(at, timeZone);
  const now = p.hour * 60 + p.minute;
  const f = parseCutoff(from);
  const t = parseCutoff(to);
  const a = f.hour * 60 + f.minute;
  const b = t.hour * 60 + t.minute;
  return a <= b ? now >= a && now <= b : now >= a || now <= b;
}
