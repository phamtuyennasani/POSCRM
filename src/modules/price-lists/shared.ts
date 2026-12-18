import { mulRatio, roundTo, type Money } from "@/lib/money";

// Kênh bán, bảng giá (2.6, KE-HOACH 5.3 "Quy tắc kênh bán, bảng giá"). Hàm thuần dùng chung cho
// máy chủ và giao diện: bảng giá nào khớp, khi nào phải chọn, hai bảng có lúc nào cùng khớp, công thức.

export type ChannelKind = "DINE_IN" | "TAKEAWAY" | "APP";

export interface ChannelView {
  id: string;
  kind: ChannelKind;
  name: string;
  commissionBp: number; // phần vạn
  feePerOrder: number;
  active: boolean;
  system: boolean; // kênh có sẵn, không xóa, không ngừng
}

/** Điều kiện của bảng giá; để trống là không giới hạn. */
export interface PriceListScope {
  id: string;
  name: string;
  dateFrom: string | null; // ngày bán hàng YYYY-MM-DD
  dateTo: string | null;
  weekdays: number[]; // 0 = Chủ nhật ... 6 = Thứ 7
  timeFrom: string | null; // HH:mm
  timeTo: string | null; // không tính phút này
  customerGroupIds?: string[];
  areaIds: string[];
  channelIds: string[];
  active: boolean;
}

export interface PriceListView extends PriceListScope {
  itemCount: number; // số món, cỡ món có giá riêng
}

/** Một dòng trong bảng so sánh: món không có cỡ, hoặc từng cỡ của món. */
export interface PriceRow {
  targetId: string; // mã cỡ, hoặc mã món khi món không có cỡ
  productId: string;
  code: string;
  name: string;
  unit: string;
  categoryId: string;
  listed: Money; // giá niêm yết
  active: boolean;
  prices: Record<string, Money>; // theo mã bảng giá
}

/** Thời điểm và đơn đang xét. */
export interface MatchContext {
  day: string; // ngày bán hàng
  minutes: number; // phút trong ngày theo giờ quán
  customerGroupIds?: string[];
  areaIds: string[]; // khu của các bàn đơn đang ngồi
  channelId: string | null;
}

export type Mismatch =
  "inactive" | "not_started" | "expired" | "weekday" | "time" | "area" | "channel" | "group";

export const MISMATCH_LABEL: Record<Mismatch, string> = {
  inactive: "Ngừng dùng",
  not_started: "Chưa tới ngày",
  expired: "Hết hạn",
  weekday: "Khác thứ",
  time: "Ngoài giờ",
  group: "Khác nhóm khách",
  area: "Khác khu",
  channel: "Khác kênh",
};

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Thứ của một ngày "YYYY-MM-DD" (0 = Chủ nhật). */
export function weekdayOf(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Trong khung giờ, không tính phút cuối; khung qua nửa đêm (22:00–02:00) vẫn đúng. */
export function inTimeWindow(minutes: number, from: string | null, to: string | null): boolean {
  if (!from || !to) return true;
  const a = toMinutes(from);
  const b = toMinutes(to);
  return a <= b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

/** Phần điều kiện theo thời gian (chưa xét khu, kênh): trang quản lý dùng để hiện trạng thái. */
export function timeMismatch(
  l: Omit<PriceListScope, "id" | "name" | "areaIds" | "channelIds">,
  at: { day: string; minutes: number },
): Mismatch | null {
  if (!l.active) return "inactive";
  if (l.dateFrom && at.day < l.dateFrom) return "not_started";
  if (l.dateTo && at.day > l.dateTo) return "expired";
  if (l.weekdays.length && !l.weekdays.includes(weekdayOf(at.day))) return "weekday";
  if (!inTimeWindow(at.minutes, l.timeFrom, l.timeTo)) return "time";
  return null;
}

/** Vì sao bảng giá không khớp với đơn lúc này; null là khớp. */
export function mismatchOf(l: PriceListScope, ctx: MatchContext): Mismatch | null {
  const t = timeMismatch(l, ctx);
  if (t) return t;
  if (
    l.customerGroupIds?.length &&
    !l.customerGroupIds.some((id) => ctx.customerGroupIds?.includes(id))
  )
    return "group";
  if (l.channelIds.length && !(ctx.channelId && l.channelIds.includes(ctx.channelId)))
    return "channel";
  if (l.areaIds.length && !l.areaIds.some((a) => ctx.areaIds.includes(a))) return "area";
  return null;
}

export type PriceListMode = "AUTO" | "CHOSEN" | "FIXED";

/** Lựa chọn lưu trên đơn: listId trống với CHOSEN, FIXED là giữ giá niêm yết. */
export interface StoredChoice {
  mode: PriceListMode;
  listId: string | null;
}

export interface ResolvedList<T extends PriceListScope = PriceListScope> {
  mode: PriceListMode; // lựa chọn còn hiệu lực; hết hiệu lực thì về AUTO
  current: T | null; // null: giá niêm yết
  matches: T[];
  needsChoice: boolean; // từ hai bảng cùng khớp mà thu ngân chưa chọn
}

/**
 * Bảng giá áp cho món gọi lúc này. Tự áp chỉ khi đúng một bảng khớp. Bảng thu ngân chọn giữ tới khi
 * hết khớp; bảng do người có quyền sửa giá chọn giữ cho cả đơn (trừ khi bảng bị ngừng, bị xóa).
 */
export function resolvePriceList<T extends PriceListScope>(
  lists: readonly T[],
  ctx: MatchContext,
  choice: StoredChoice = { mode: "AUTO", listId: null },
): ResolvedList<T> {
  const matches = lists.filter((l) => !mismatchOf(l, ctx));
  if (choice.mode === "FIXED") {
    const l = choice.listId ? lists.find((x) => x.id === choice.listId && x.active) : null;
    if (l || !choice.listId)
      return { mode: "FIXED", current: l ?? null, matches, needsChoice: false };
  }
  if (choice.mode === "CHOSEN" && matches.length > 1) {
    const l = matches.find((x) => x.id === choice.listId);
    if (l || !choice.listId)
      return { mode: "CHOSEN", current: l ?? null, matches, needsChoice: false };
  }
  return {
    mode: "AUTO",
    current: matches.length === 1 ? matches[0] : null,
    matches,
    needsChoice: matches.length > 1,
  };
}

/**
 * Lựa chọn của thu ngân lưu thành gì và có cần quyền sửa giá không: chọn giữa các bảng đang cùng khớp
 * (hoặc giữ giá niêm yết khi đang phải chọn) thì không; đúng bảng đang tự áp thì về tự động;
 * còn lại là đổi giá.
 */
export function classifyChoice(
  matches: readonly { id: string }[],
  listId: string | null,
): { mode: PriceListMode; needsApproval: boolean } {
  const auto = matches.length === 1 ? matches[0].id : null;
  if (matches.length > 1) {
    if (!listId || matches.some((m) => m.id === listId))
      return { mode: "CHOSEN", needsApproval: false };
  } else if (listId === auto) {
    return { mode: "AUTO", needsApproval: false };
  }
  return { mode: "FIXED", needsApproval: true };
}

/**
 * Còn bao nhiêu phút tới lúc có bảng giá bắt đầu hoặc hết khớp theo giờ, theo ngày; null là không có
 * mốc nào. Màn thu ngân hẹn giờ tải lại đơn để giá trên thực đơn luôn đúng.
 */
export function minutesToNextChange(
  lists: readonly PriceListScope[],
  minutes: number,
  cutoffMinutes: number,
): number | null {
  const marks = new Set<number>();
  for (const l of lists) {
    if (!l.active) continue;
    if (l.timeFrom && l.timeTo) {
      marks.add(toMinutes(l.timeFrom));
      marks.add(toMinutes(l.timeTo));
    }
    if (l.dateFrom || l.dateTo || l.weekdays.length) marks.add(cutoffMinutes);
  }
  if (!marks.size) return null;
  return Math.min(...[...marks].map((m) => (m - minutes + 1440) % 1440 || 1440));
}

// ───────────────────────────── Hai bảng có lúc cùng khớp ─────────────────────────────

const meets = <V>(a: readonly V[], b: readonly V[]) =>
  a.length === 0 || b.length === 0 || a.some((x) => b.includes(x));

/** Các đoạn phút trong ngày của khung giờ, tách đôi khi qua nửa đêm. */
function segments(l: PriceListScope): [number, number][] {
  if (!l.timeFrom || !l.timeTo) return [[0, 1440]];
  const a = toMinutes(l.timeFrom);
  const b = toMinutes(l.timeTo);
  return a <= b
    ? [[a, b]]
    : [
        [a, 1440],
        [0, b],
      ];
}

/**
 * Hai bảng giá đang dùng có thể cùng khớp một đơn không (khi đó thu ngân phải chọn). Bảng giới hạn khu
 * chỉ khớp đơn tại bàn. Không xét đơn ngồi nhiều bàn ở hai khu.
 */
export function mayOverlap(a: PriceListScope, b: PriceListScope, dineInId: string | null): boolean {
  if (!a.active || !b.active) return false;
  if (a.dateTo && b.dateFrom && a.dateTo < b.dateFrom) return false;
  if (b.dateTo && a.dateFrom && b.dateTo < a.dateFrom) return false;
  if (!meets(a.weekdays, b.weekdays)) return false;
  if (!segments(a).some(([x, y]) => segments(b).some(([u, v]) => x < v && u < y))) return false;
  if (!meets(a.areaIds, b.areaIds)) return false;
  if (!meets(a.channelIds, b.channelIds)) return false;
  if (a.areaIds.length || b.areaIds.length) {
    const both = [a, b].every((l) => !l.channelIds.length || l.channelIds.includes(dineInId ?? ""));
    if (!both) return false;
  }
  return true;
}

// ───────────────────────────── Công thức giá ─────────────────────────────

export interface PriceFormula {
  op: "DOWN" | "UP";
  type: "PERCENT" | "AMOUNT";
  value: number; // PERCENT: phần vạn; AMOUNT: đồng
  step: number; // làm tròn tới bội số; 0 là không làm tròn
}

export const FORMULA_STEPS = [0, 100, 500, 1000, 5000];

export function applyFormula(base: Money, f: PriceFormula): Money {
  const delta = f.type === "PERCENT" ? mulRatio(base, f.value, 10000) : f.value;
  return roundTo(Math.max(0, f.op === "DOWN" ? base - delta : base + delta), f.step);
}

// ───────────────────────────── Chữ hiển thị ─────────────────────────────

export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const WEEKDAY_LABEL = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** "T2–T6", "T7, CN"; chọn đủ bảy ngày hoặc để trống là không giới hạn. */
export function weekdaysText(days: readonly number[]): string {
  const on = WEEKDAY_ORDER.filter((d) => days.includes(d));
  if (on.length === 0 || on.length === 7) return "";
  const runs: number[][] = [];
  for (const d of on) {
    const last = runs.at(-1);
    if (last && WEEKDAY_ORDER.indexOf(d) === WEEKDAY_ORDER.indexOf(last.at(-1)!) + 1) last.push(d);
    else runs.push([d]);
  }
  return runs
    .map((r) =>
      r.length > 2
        ? `${WEEKDAY_LABEL[r[0]]}–${WEEKDAY_LABEL[r.at(-1)!]}`
        : r.map((d) => WEEKDAY_LABEL[d]).join(", "),
    )
    .join(", ");
}

export const dayText = (day: string) => day.split("-").reverse().join("/");

/** Mô tả phạm vi một dòng: "01/12/2026 – 31/12/2026 · T2–T6 · 14:00–17:00 · Tại quán · Tầng 1". */
export function scopeText(
  l: Omit<PriceListScope, "id" | "name" | "active">,
  names: { area: (id: string) => string; channel: (id: string) => string },
): string {
  const dates =
    l.dateFrom && l.dateTo
      ? `${dayText(l.dateFrom)} – ${dayText(l.dateTo)}`
      : l.dateFrom
        ? `từ ${dayText(l.dateFrom)}`
        : l.dateTo
          ? `đến ${dayText(l.dateTo)}`
          : "";
  const time = l.timeFrom && l.timeTo ? `${l.timeFrom}–${l.timeTo}` : "";
  const when = [dates, weekdaysText(l.weekdays), time].filter(Boolean);
  return [
    ...(when.length ? when : ["Luôn hiệu lực"]),
    l.channelIds.length ? l.channelIds.map(names.channel).join(", ") : "Mọi kênh",
    ...(l.customerGroupIds?.length ? [l.customerGroupIds.length + " nhóm khách"] : []),
    ...(l.areaIds.length ? [l.areaIds.map(names.area).join(", ")] : []),
  ].join(" · ");
}
