import { z } from "zod";
import { addDays, dayKeySchema } from "./shared";

// Báo cáo vận hành (2.10, KE-HOACH 5.8): phần dùng chung máy chủ và giao diện.

export const MAX_PERIOD_DAYS = 366;

/** Kỳ báo cáo theo ngày bán hàng; bỏ trống là hôm nay. */
export const periodSchema = z.object({
  from: dayKeySchema.optional(),
  to: dayKeySchema.optional(),
});

export const PERIOD_PRESETS = ["today", "yesterday", "7d", "month", "last", "custom"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];
export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  today: "Hôm nay",
  yesterday: "Hôm qua",
  "7d": "7 ngày",
  month: "Tháng này",
  last: "Tháng trước",
  custom: "Chọn ngày",
};

export interface Period {
  from: string;
  to: string;
}

export function presetPeriod(p: Exclude<PeriodPreset, "custom">, today: string): Period {
  switch (p) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "month":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "last": {
      const end = addDays(`${today.slice(0, 8)}01`, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
  }
}

/** Kỳ đang xem ứng với nút chọn nhanh nào; không khớp nút nào là "Chọn ngày". */
export function presetOf(period: Period, today: string): PeriodPreset {
  return (
    PERIOD_PRESETS.find((p) => {
      if (p === "custom") return false;
      const x = presetPeriod(p, today);
      return x.from === period.from && x.to === period.to;
    }) ?? "custom"
  );
}

/** Kỳ ghi trên địa chỉ trang (?tu=2026-12-01&den=2026-12-18); không hợp lệ thì trả về null. */
export function periodFromSearch(sp: Record<string, string | string[] | undefined>): Period | null {
  const r = z.object({ tu: dayKeySchema, den: dayKeySchema }).safeParse(sp);
  if (!r.success || r.data.tu > r.data.den) return null;
  const period = { from: r.data.tu, to: r.data.den };
  return periodDays(period) <= MAX_PERIOD_DAYS ? period : null;
}

/** Số ngày của kỳ, tính cả hai đầu. */
export function periodDays({ from, to }: Period): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

/** Thứ trong tuần của một ngày: 0 là Chủ nhật. */
export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export const WEEKDAY_LABEL = [
  "Chủ nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];

export const WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** "18:00 – 19:00" */
export function hourText(key: string) {
  const h = Number(key);
  const two = (n: number) => String(n % 24).padStart(2, "0");
  return `${two(h)}:00 – ${two(h + 1)}:00`;
}

export const percentText = (part: number, whole: number) =>
  whole > 0
    ? `${((part / whole) * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`
    : "–";

// ───────────────────────────── Bán hàng theo kỳ (2.10.1, 2.10.4) ─────────────────────────────

export interface TimeRow {
  key: string;
  receipts: number;
  guests: number;
  revenue: number;
  /** Tiền hoàn ở các phiếu lập trong khoảng này (chỉ có khi xem theo ngày, theo tháng) */
  refunds: number;
  /** Số ngày của kỳ rơi vào dòng này, để tính trung bình mỗi ngày (theo thứ, theo giờ) */
  days: number;
}

export interface StaffSalesRow {
  id: string | null;
  name: string;
  receipts: number;
  guests: number;
  revenue: number;
  collected: number; // tiền đã thu ở các hóa đơn này, theo người bấm thu
}

export interface ItemSalesRow {
  name: string;
  group: string;
  unit: string;
  byWeight: boolean;
  qty: number; // phần nghìn
  discount: number;
  amount: number;
}

export interface TableSalesRow {
  /** Có khi báo cáo gộp nhiều chi nhánh: bàn của nơi nào. Màn hình cộng theo tên khu vực, tệp Excel giữ từng bàn. */
  branchId?: string;
  areaId: string | null;
  area: string;
  table: string | null; // trống: đơn không ngồi bàn
  receipts: number;
  guests: number;
  revenue: number;
  minutes: number; // tổng số phút từ lúc mở tới lúc thu đủ
}

export interface ChannelSalesRow {
  key: string;
  label: string;
  app: boolean;
  receipts: number;
  revenue: number;
  refunds: number;
  commission: number;
  fee: number;
  remain: number; // doanh thu − hoàn − chiết khấu − phí (chưa trừ giá vốn)
}

/** Nhóm của món không còn trong thực đơn. */
export const OUTSIDE_MENU = "Ngoài thực đơn";

export interface SalesAnalysis extends Period {
  today: string;
  cutoff: string;
  generatedAt: string;
  total: {
    receipts: number;
    guests: number;
    revenue: number;
    refunds: number;
    itemsAmount: number; // tiền hàng sau giảm giá từng món
    commission: number;
    fee: number;
    remain: number;
  };
  byDay: TimeRow[];
  byHour: TimeRow[];
  byWeekday: TimeRow[];
  byMonth: TimeRow[];
  staff: StaffSalesRow[];
  items: ItemSalesRow[];
  tables: TableSalesRow[];
  channels: ChannelSalesRow[];
}

// ───────────────────────────── Hủy món, giảm giá, hoàn tiền (2.10.2) ─────────────────────────────

export interface LossGroup {
  /** Mã người làm ở bảng "theo người làm": hai người trùng tên vẫn là hai dòng, kể cả khi cộng nhiều chi nhánh */
  id?: string;
  name: string;
  count: number;
  amount: number;
}

export interface LossLine {
  /** Có khi báo cáo gộp nhiều chi nhánh */
  branchId?: string;
  at: string;
  orderId: string;
  order: string;
  label: string; // "Bàn 3"
  what: string; // "2 Bia lon", "Cả đơn", "Hoàn một phần"
  amount: number;
  reason: string;
  by: string | null;
  approvedBy: string | null;
  flag: string | null; // "sau tạm tính", "cả đơn"
  closed: boolean; // đơn đã đóng, mở được ở trang Hóa đơn
}

export interface LossPart {
  count: number;
  amount: number;
  byReason: LossGroup[];
  byUser: LossGroup[];
  lines: LossLine[]; // mới nhất trước; API cắt bớt, Excel đủ
}

export interface LossReport extends Period {
  today: string;
  generatedAt: string;
  revenue: number;
  cancels: LossPart & { afterProvisional: number };
  cancelledOrders: LossLine[];
  /** Khách trả lại khi kiểm đồ, món cân lại nhẹ hơn: tiền đã trừ khỏi đơn trước khi thu, liệt kê riêng, không cộng vào hủy món */
  returns: LossPart;
  discounts: LossPart & { items: number; orders: number };
  /** Sửa giá món: chênh lệch so với giá gốc, số dương là bán thấp hơn giá gốc */
  prices: LossPart;
  refunds: LossPart & { byMethod: LossGroup[] };
}

/** Số dòng chi tiết trả về màn hình; nhiều hơn thì xuất Excel. */
export const LINE_LIMIT = 300;

// ───────────────────────────── Dấu hiệu bất thường (2.10.3) ─────────────────────────────

export const ANOMALY_KINDS = ["CANCEL_AFTER_BILL", "MANY_BILLS", "LONG_OPEN", "DRAWER"] as const;
export type AnomalyKind = (typeof ANOMALY_KINDS)[number];
export const ANOMALY_LABEL: Record<AnomalyKind, string> = {
  CANCEL_AFTER_BILL: "Hủy sau tạm tính",
  MANY_BILLS: "Tạm tính nhiều lần",
  LONG_OPEN: "Mở quá lâu",
  DRAWER: "Mở két",
};
export const ANOMALY_TITLE: Record<AnomalyKind, string> = {
  CANCEL_AFTER_BILL: "Hủy món sau khi in tạm tính",
  MANY_BILLS: "In tạm tính nhiều lần",
  LONG_OPEN: "Đơn mở quá lâu",
  DRAWER: "Mở két không có giao dịch",
};

export interface AnomalyEvent {
  /** Có khi báo cáo gộp nhiều chi nhánh */
  branchId?: string;
  kind: AnomalyKind;
  at: string;
  /** Đỏ: nên xem ngay. Vàng: để ý. */
  severe: boolean;
  place: string; // "Bàn 4", "Mang về #12", "Két"
  detail: string;
  by: string | null;
  approvedBy: string | null;
  /** Đơn đã đóng thì mở được ở trang Hóa đơn */
  order: { id: string; code: string } | null;
}

export interface StaffRate {
  /** Có khi báo cáo gộp nhiều chi nhánh: tỷ lệ so trong nội bộ chi nhánh này */
  branchId?: string;
  id: string | null;
  name: string;
  sold: number; // tiền hàng bán ra trước giảm giá
  entered: number; // tiền hàng bán ra cộng món hủy: mẫu số của tỷ lệ hủy
  cancelCount: number;
  cancelAmount: number;
  discountCount: number;
  discountAmount: number;
  /** Gấp mấy lần phần còn lại của quán; null khi không so được */
  cancelTimes: number | null;
  discountTimes: number | null;
  cancelHigh: boolean;
  discountHigh: boolean;
}

export const RATE_BASES = ["actor", "staff"] as const;
export type RateBasis = (typeof RATE_BASES)[number];
export const RATE_BASIS_LABEL: Record<RateBasis, string> = {
  actor: "Người thao tác",
  staff: "Nhân viên phụ trách đơn",
};

export interface AnomalyReport extends Period {
  today: string;
  generatedAt: string;
  limits: { prints: number; openMinutes: number; rateTimes: number };
  /** Báo cáo gộp mà các chi nhánh đặt ngưỡng khác nhau: `limits` chỉ là của nơi đầu tiên */
  limitsDiffer?: boolean;
  counts: Record<AnomalyKind, number>;
  /** Vài chỗ tiêu biểu ghi dưới mỗi ô đếm */
  samples: Record<AnomalyKind, string[]>;
  events: AnomalyEvent[];
  totalEvents: number;
  rates: Record<RateBasis, StaffRate[]>;
}

/** Mở két để đếm tiền mà quá ngần này phút chưa kết ca thì tính là mở két không có giao dịch. */
export const DRAWER_COUNT_MINUTES = 30;

/** Phải có từ ngần này lần hủy hoặc giảm giá mới so tỷ lệ, để một hai lần lẻ không bị đánh dấu. */
export const RATE_MIN_COUNT = 3;

/**
 * So tỷ lệ của từng người với phần còn lại của quán (không tính chính người đó), để quán chỉ có
 * hai thu ngân vẫn thấy được người lệch. Phần còn lại không hủy lần nào thì coi là lệch hẳn.
 */
export function compareRates(
  rows: { base: number; count: number; amount: number }[],
  times: number,
): { times: number | null; high: boolean }[] {
  const base = rows.reduce((s, r) => s + r.base, 0);
  const amount = rows.reduce((s, r) => s + r.amount, 0);
  return rows.map((r) => {
    const restBase = base - r.base;
    if (r.base <= 0 || restBase <= 0 || r.amount <= 0) return { times: null, high: false };
    const rest = (amount - r.amount) / restBase;
    if (rest <= 0) return { times: null, high: r.count >= RATE_MIN_COUNT };
    const ratio = r.amount / r.base / rest;
    return { times: ratio, high: ratio >= times && r.count >= RATE_MIN_COUNT };
  });
}
