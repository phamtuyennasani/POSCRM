// Đọc ngày giờ người dùng gõ và đổi qua lại với chuỗi "2026-12-23" mà hệ thống lưu.
// Không đi qua giờ UTC ở bất kỳ bước nào: quán ở UTC+7, lệch một ngày là lệch cả sổ quỹ.

export const FIRST_YEAR = 1900;
export const LAST_YEAR = 2100;

/** live: gõ đã đủ nên nhận ngay; gõ tắt như "23/12" thì chờ rời ô, vì có thể còn gõ tiếp năm. */
export type Typed = { value: string; live: boolean };

const pad = (n: number) => String(n).padStart(2, "0");

function typed(value: string | null, live: boolean): Typed | null {
  return value ? { value, live } : null;
}

function makeDay(year: number, month: number, date: number): string | null {
  if (year < FIRST_YEAR || year > LAST_YEAR || month < 1 || month > 12) return null;
  // Ngày 0 của tháng sau là ngày cuối tháng này, tự đúng với năm nhuận.
  if (date < 1 || date > new Date(year, month, 0).getDate()) return null;
  return `${year}-${pad(month)}-${pad(date)}`;
}

function makeTime(hour: number, minute: number): string | null {
  return hour > 23 || minute > 59 ? null : `${pad(hour)}:${pad(minute)}`;
}

/** "23/12/2026", "23122026", "2026-12-23"; "23/12" lấy năm nay. Sai thì trả về null. */
export function readDay(text: string, thisYear: number): Typed | null {
  const t = text.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) return typed(makeDay(Number(iso[1]), Number(iso[2]), Number(iso[3])), true);
  const full = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(t);
  if (full) return typed(makeDay(Number(full[3]), Number(full[2]), Number(full[1])), true);
  const short = /^(\d{1,2})[/.-](\d{1,2})$/.exec(t);
  return short && typed(makeDay(thisYear, Number(short[2]), Number(short[1])), false);
}

/** "8:30", "0830", "8h30"; "830" và "8" cũng hiểu nhưng chờ rời ô. Sai thì trả về null. */
export function readTime(text: string): Typed | null {
  const t = text.trim();
  const full = /^(\d{1,2})[:hg.](\d{2})$/i.exec(t) ?? /^(\d{2})(\d{2})$/.exec(t);
  if (full) return typed(makeTime(Number(full[1]), Number(full[2])), true);
  const short = /^(\d)(\d{2})$/.exec(t) ?? /^(\d{1,2})[hg]?$/i.exec(t);
  return short && typed(makeTime(Number(short[1]), Number(short[2] ?? 0)), false);
}

/**
 * "23/12/2026 19:30" hoặc "2026-12-23T19:30". Chỉ gõ ngày thì giữ giờ đang có;
 * chưa có giờ thì trả về riêng ngày để ô nhắc chọn thêm giờ.
 */
export function readDayTime(
  text: string,
  thisYear: number,
  currentTime = "",
): Typed | { day: string } | null {
  const t = text.trim();
  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(t);
  const parts = iso ? null : /^(\S+)[\s,·]+(\S+)$/.exec(t);
  const day = readDay(iso?.[1] ?? parts?.[1] ?? t, thisYear);
  if (!day) return null;
  if (!iso && !parts) {
    return currentTime ? { value: `${day.value}T${currentTime}`, live: false } : { day: day.value };
  }
  const time = readTime(iso?.[2] ?? parts?.[2] ?? "");
  return time && { value: `${day.value}T${time.value}`, live: time.live };
}

/** "2026-12-23T19:30" → "23/12/2026 19:30"; chỉ có ngày thì "23/12/2026". */
export function dayTimeText(value: string): string {
  const [day, time] = value.split("T");
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}${time ? ` ${time.slice(0, 5)}` : ""}`;
}

/** Ngày theo lịch trên máy, chỉ dùng để vẽ lịch. */
export function dayToDate(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function dateToDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Giới hạn có thể chỉ ghi ngày trong khi giá trị có cả giờ: so đúng phần giới hạn ghi. */
export function inRange(value: string, min?: string, max?: string): boolean {
  return !(min && value.slice(0, min.length) < min) && !(max && value.slice(0, max.length) > max);
}

/**
 * Ngày mà nút "Hôm nay" chọn. Sau 0 giờ nhưng chưa tới giờ cắt ngày, quán vẫn đang bán cho hôm qua
 * và máy chủ chỉ cho chọn tới hôm qua, nên lấy đúng ngày đó. Ngoài khoảng cho phép thì null.
 */
export function todayWithin(today: string, min?: string, max?: string): string | null {
  if (inRange(today, min, max)) return today;
  if (!max || !inRange(max.slice(0, 10), min)) return null;
  const next = dayToDate(max);
  next.setDate(next.getDate() + 1);
  return dateToDay(next) === today ? max.slice(0, 10) : null;
}
