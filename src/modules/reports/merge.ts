import {
  ANOMALY_KINDS,
  OUTSIDE_MENU,
  type AnomalyKind,
  type AnomalyReport,
  type LossGroup,
  type LossPart,
  type LossReport,
  type Period,
  type RateBasis,
  type SalesAnalysis,
  type TimeRow,
} from "./ops-shared";
import type { Dashboard, MethodTotal, SalesReport, SalesSums } from "./shared";

// Số liệu của nhiều chi nhánh cộng lại (quyết định 146). Mỗi chi nhánh vẫn tính bằng đúng hàm của một chi nhánh,
// theo giờ cắt ngày của nơi đó, rồi mới cộng: tổng luôn bằng tổng các nơi, không có cách tính thứ hai.

const KIND_ORDER = ["CASH", "BANK", "CARD", "APP"];
const kindRank = (k: string) => {
  const i = KIND_ORDER.indexOf(k);
  return i < 0 ? 99 : i;
};

/** Gộp các dòng cùng khóa, cộng mọi cột số; cột chữ giữ của dòng đầu. */
export function sumBy<T extends object>(rows: T[], key: (row: T) => string): T[] {
  const out = new Map<string, T>();
  for (const row of rows) {
    const k = key(row);
    const have = out.get(k) as Record<string, unknown> | undefined;
    if (!have) {
      out.set(k, { ...row });
      continue;
    }
    for (const [name, value] of Object.entries(row))
      if (typeof value === "number") have[name] = (have[name] as number) + value;
  }
  return [...out.values()];
}

const methods = (rows: MethodTotal[]) =>
  sumBy(rows, (m) => `${m.kind}:${m.name}`).sort((a, b) => kindRank(a.kind) - kindRank(b.kind));

type Part<T> = { branchId: string; data: T };

/** Dòng trong danh sách gộp mang mã chi nhánh để màn hình ghi được dòng nào của nơi nào. */
function rowsOf<T extends { at: string }>(
  parts: Part<SalesReport>[],
  pick: (r: SalesReport) => T[],
) {
  return parts
    .flatMap((p) => pick(p.data).map((row) => ({ ...row, branchId: p.branchId })))
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** Ca, phiếu thu chi, đơn hủy của mọi nơi cộng thành con số. */
function sumsOf(all: SalesReport[]): SalesSums {
  const shifts = all.flatMap((r) => r.shifts);
  const add = (pick: (s: SalesReport["shifts"][number]) => number) =>
    shifts.reduce((n, s) => n + pick(s), 0);
  return {
    shifts: {
      count: shifts.length,
      open: shifts.filter((s) => s.status === "OPEN").length,
      receipts: add((s) => s.receipts),
      revenue: add((s) => s.revenue),
      expectedCash: add((s) => s.expectedCash),
      off: shifts.filter((s) => s.difference).length,
      difference: add((s) => s.difference ?? 0),
    },
    vouchers: sumBy(
      all.flatMap((r) =>
        r.vouchers.list.map(({ kind, category, amount }) => ({ kind, category, count: 1, amount })),
      ),
      (v) => `${v.kind}:${v.category}`,
    ).sort((a, b) => b.amount - a.amount),
    cancelledOrders: all.reduce((n, r) => n + r.cancelledOrders.length, 0),
  };
}

/** Bỏ các danh sách từng dòng của báo cáo gộp trước khi gửi về màn hình; tệp Excel vẫn đủ từng dòng. */
export function totalsOnly(r: SalesReport): SalesReport {
  if (!r.sums) return r;
  return {
    ...r,
    cancels: { ...r.cancels, lines: [] },
    cancelledOrders: [],
    refunds: { ...r.refunds, list: [] },
    vouchers: { ...r.vouchers, list: [] },
    shifts: [],
  };
}

/** Giờ cắt ngày của các nơi: giống nhau thì một giờ, khác nhau thì ghi khoảng sớm nhất đến muộn nhất. */
function cutoffs(all: { cutoff: string }[]) {
  const times = [...new Set(all.map((r) => r.cutoff))].sort();
  return times.length > 1 ? `${times[0]} – ${times.at(-1)}` : times[0];
}

export function mergeSales(parts: Part<SalesReport>[]): SalesReport {
  const all = parts.map((p) => p.data);
  const [first] = all;
  if (all.length === 1) return first;
  const sum = (pick: (r: SalesReport) => number) => all.reduce((total, r) => total + pick(r), 0);
  const open = all.flatMap((r) => (r.open ? [r.open] : []));
  return {
    kind: first.kind,
    title: first.title,
    day: first.day,
    from: all.map((r) => r.from).sort()[0],
    to: all
      .map((r) => r.to)
      .sort()
      .at(-1)!,
    generatedAt: first.generatedAt,
    cutoff: cutoffs(all),
    receipts: sum((r) => r.receipts),
    guests: sum((r) => r.guests),
    revenue: sum((r) => r.revenue),
    netRevenue: sum((r) => r.netRevenue),
    gross: sum((r) => r.gross),
    itemDiscount: sum((r) => r.itemDiscount),
    orderDiscount: sum((r) => r.orderDiscount),
    surcharge: sum((r) => r.surcharge),
    taxTotal: sum((r) => r.taxTotal),
    taxAdded: sum((r) => r.taxAdded),
    rounding: sum((r) => r.rounding),
    discountCount: sum((r) => r.discountCount),
    byMethod: methods(all.flatMap((r) => r.byMethod)),
    byType: sumBy(
      all.flatMap((r) => r.byType),
      (t) => t.type,
    ).sort((a, b) => b.amount - a.amount),
    items: sumBy(
      all.flatMap((r) => r.items),
      (i) => `${i.name}\u0000${i.unit}\u0000${i.byWeight ? 1 : 0}`,
    ).sort((a, b) => b.amount - a.amount || b.qty - a.qty || a.name.localeCompare(b.name, "vi")),
    cancels: {
      count: sum((r) => r.cancels.count),
      amount: sum((r) => r.cancels.amount),
      afterProvisional: sum((r) => r.cancels.afterProvisional),
      byReason: sumBy(
        all.flatMap((r) => r.cancels.byReason),
        (c) => c.reason,
      ).sort((a, b) => b.count - a.count || b.amount - a.amount),
      lines: rowsOf(parts, (r) => r.cancels.lines),
    },
    cancelledOrders: rowsOf(parts, (r) => r.cancelledOrders),
    refunds: {
      count: sum((r) => r.refunds.count),
      amount: sum((r) => r.refunds.amount),
      byMethod: methods(all.flatMap((r) => r.refunds.byMethod)),
      list: rowsOf(parts, (r) => r.refunds.list),
    },
    vouchers: {
      in: sum((r) => r.vouchers.in),
      out: sum((r) => r.vouchers.out),
      list: rowsOf(parts, (r) => r.vouchers.list),
    },
    shifts: parts
      .flatMap((p) => p.data.shifts.map((s) => ({ ...s, branchId: p.branchId })))
      .sort((a, b) => a.openedAt.localeCompare(b.openedAt)),
    // Két tiền là của từng ca ở từng nơi, không cộng thành một két
    cash: null,
    open: open.length
      ? {
          orders: open.reduce((n, o) => n + o.orders, 0),
          guests: open.reduce((n, o) => n + o.guests, 0),
          amount: open.reduce((n, o) => n + o.amount, 0),
          paid: open.reduce((n, o) => n + o.paid, 0),
        }
      : null,
    sums: sumsOf(all),
  };
}

export function mergeDashboards(parts: Part<Dashboard>[]): Dashboard {
  const all = parts.map((p) => p.data);
  const [first] = all;
  if (all.length === 1) return first;
  const compare = all.flatMap((d) => (d.compare ? [d.compare] : []));
  const cash = all.flatMap((d) => (d.expectedCash ? [d.expectedCash] : []));
  return {
    range: first.range,
    label: first.label,
    days: {
      from: all.map((d) => d.days.from).sort()[0],
      to: all
        .map((d) => d.days.to)
        .sort()
        .at(-1)!,
    },
    generatedAt: first.generatedAt,
    cutoff: cutoffs(all),
    report: totalsOnly(
      mergeSales(parts.map((p) => ({ branchId: p.branchId, data: p.data.report }))),
    ),
    compare: compare.length
      ? { revenue: compare.reduce((n, c) => n + c.revenue, 0), label: compare[0].label }
      : null,
    tables: {
      busy: all.reduce((n, d) => n + d.tables.busy, 0),
      total: all.reduce((n, d) => n + d.tables.total, 0),
    },
    seated: all.reduce((n, d) => n + d.seated, 0),
    daily: sumBy(
      all.flatMap((d) => d.daily.map((x) => ({ ...x, partial: 0 }))),
      (x) => x.day,
    )
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((x) => ({
        ...x,
        partial: all.some((d) => d.daily.some((y) => y.day === x.day && y.partial)),
      })),
    expectedCash: cash.length
      ? {
          shift: cash.length === 1 ? cash[0].shift : `${cash.length} ca đang mở`,
          amount: cash.reduce((n, c) => n + c.amount, 0),
        }
      : null,
  };
}

// ───────────────────────────── Báo cáo vận hành (2.10) ─────────────────────────────

/** Các dòng chi tiết của mọi nơi, mỗi dòng mang mã chi nhánh. */
function tagged<T, R extends object>(parts: Part<T>[], pick: (data: T) => R[]) {
  return parts.flatMap((p) => pick(p.data).map((row) => ({ ...row, branchId: p.branchId })));
}

const newestFirst = (a: { at: string }, b: { at: string }) => b.at.localeCompare(a.at);
const byAmount = (a: LossGroup, b: LossGroup) => b.amount - a.amount || b.count - a.count;
const byRevenue = (a: { revenue: number }, b: { revenue: number }) => b.revenue - a.revenue;

/** Kỳ chung: thường các nơi cùng một kỳ, chỉ lệch khi mỗi nơi tự lấy "hôm nay" theo giờ cắt ngày riêng. */
function periodOf(all: Period[]): Period {
  return {
    from: all.map((r) => r.from).sort()[0],
    to: all
      .map((r) => r.to)
      .sort()
      .at(-1)!,
  };
}

/** Cộng theo ngày, giờ, thứ, tháng. Số ngày của kỳ là chung cho mọi nơi nên không cộng. */
function timeRows(lists: TimeRow[][]) {
  const rows = lists.flat();
  const days = new Map<string, number>();
  for (const r of rows) days.set(r.key, Math.max(days.get(r.key) ?? 0, r.days));
  return sumBy(rows, (r) => r.key).map((r) => ({ ...r, days: days.get(r.key)! }));
}

/**
 * Bán hàng theo kỳ của nhiều chi nhánh. Nhân viên gộp theo người, món gộp theo tên và đơn vị, kênh gộp theo kênh;
 * bàn thì của riêng từng nơi nên giữ từng dòng kèm mã chi nhánh cho tệp Excel, màn hình dùng `sumAreas`.
 */
export function mergeAnalysis(parts: Part<SalesAnalysis>[]): SalesAnalysis {
  const all = parts.map((p) => p.data);
  const [first] = all;
  const byKey = (a: TimeRow, b: TimeRow) => a.key.localeCompare(b.key);
  // Món nơi này đã bỏ khỏi thực đơn mà nơi khác còn bán thì lấy nhóm của nơi còn bán: xếp dòng có nhóm lên trước
  const outside = (i: { group: string }) => Number(i.group === OUTSIDE_MENU);
  const items = all.flatMap((r) => r.items).sort((a, b) => outside(a) - outside(b));
  return {
    ...periodOf(all),
    today: first.today,
    cutoff: cutoffs(all),
    generatedAt: first.generatedAt,
    total: sumBy(
      all.map((r) => r.total),
      () => "",
    )[0],
    byDay: timeRows(all.map((r) => r.byDay)).sort(byKey),
    // Theo giờ, theo thứ: giữ thứ tự của nơi đầu tiên (bắt đầu từ giờ cắt ngày của nơi đó)
    byHour: timeRows(all.map((r) => r.byHour)),
    byWeekday: timeRows(all.map((r) => r.byWeekday)),
    byMonth: timeRows(all.map((r) => r.byMonth)).sort(byKey),
    staff: sumBy(
      all.flatMap((r) => r.staff),
      (x) => x.id ?? "",
    ).sort((a, b) => b.revenue - a.revenue || b.collected - a.collected),
    items: sumBy(items, (i) => `${i.name}\u0000${i.unit}\u0000${i.byWeight ? 1 : 0}`).sort(
      (a, b) => b.amount - a.amount || b.qty - a.qty || a.name.localeCompare(b.name, "vi"),
    ),
    tables: tagged(parts, (r) => r.tables).sort(byRevenue),
    channels: sumBy(
      all.flatMap((r) => r.channels),
      (c) => c.key,
    ).sort(byRevenue),
  };
}

/** Bàn của báo cáo gộp cộng lại theo tên khu vực: "Bàn 1" của trăm chi nhánh là trăm bàn khác nhau. */
export function sumAreas(r: SalesAnalysis): SalesAnalysis {
  if (!r.tables.some((t) => t.branchId)) return r;
  const rows = r.tables.map((t) => ({
    areaId: null,
    area: t.area,
    table: null,
    receipts: t.receipts,
    guests: t.guests,
    revenue: t.revenue,
    minutes: t.minutes,
  }));
  return { ...r, tables: sumBy(rows, (t) => t.area).sort(byRevenue) };
}

function mergeLossParts(parts: Part<LossPart>[]): LossPart {
  const all = parts.map((p) => p.data);
  return {
    count: all.reduce((n, p) => n + p.count, 0),
    amount: all.reduce((n, p) => n + p.amount, 0),
    byReason: sumBy(
      all.flatMap((p) => p.byReason),
      (g) => g.name,
    ).sort(byAmount),
    byUser: sumBy(
      all.flatMap((p) => p.byUser),
      (g) => g.id ?? "",
    ).sort(byAmount),
    lines: tagged(parts, (p) => p.lines).sort(newestFirst),
  };
}

export function mergeLosses(parts: Part<LossReport>[]): LossReport {
  const all = parts.map((p) => p.data);
  const [first] = all;
  const sum = (pick: (r: LossReport) => number) => all.reduce((total, r) => total + pick(r), 0);
  const part = (pick: (r: LossReport) => LossPart) =>
    mergeLossParts(parts.map((p) => ({ branchId: p.branchId, data: pick(p.data) })));
  return {
    ...periodOf(all),
    today: first.today,
    generatedAt: first.generatedAt,
    revenue: sum((r) => r.revenue),
    cancels: {
      ...part((r) => r.cancels),
      afterProvisional: sum((r) => r.cancels.afterProvisional),
    },
    cancelledOrders: tagged(parts, (r) => r.cancelledOrders).sort(newestFirst),
    returns: part((r) => r.returns),
    discounts: {
      ...part((r) => r.discounts),
      items: sum((r) => r.discounts.items),
      orders: sum((r) => r.discounts.orders),
    },
    prices: part((r) => r.prices),
    refunds: {
      ...part((r) => r.refunds),
      byMethod: sumBy(
        all.flatMap((r) => r.refunds.byMethod),
        (g) => g.name,
      ).sort(byAmount),
    },
  };
}

/**
 * Dấu hiệu bất thường của nhiều chi nhánh. Tỷ lệ hủy món, giảm giá so trong nội bộ từng nơi (mỗi nơi một ngưỡng,
 * một mặt bằng riêng) nên giữ từng dòng kèm mã chi nhánh, không tính lại trên cả chuỗi.
 */
export function mergeAnomalies(parts: Part<AnomalyReport>[]): AnomalyReport {
  const all = parts.map((p) => p.data);
  const [first] = all;
  const perKind = <T>(f: (k: AnomalyKind) => T) =>
    Object.fromEntries(ANOMALY_KINDS.map((k) => [k, f(k)])) as Record<AnomalyKind, T>;
  const rates = (basis: RateBasis) =>
    tagged(parts, (r) => r.rates[basis]).sort(
      (a, b) =>
        // Người bị đánh dấu lên đầu: chuỗi đông người thì đây là những dòng cần xem
        Number(b.cancelHigh || b.discountHigh) - Number(a.cancelHigh || a.discountHigh) ||
        b.cancelAmount - a.cancelAmount ||
        b.discountAmount - a.discountAmount,
    );
  return {
    ...periodOf(all),
    today: first.today,
    generatedAt: first.generatedAt,
    limits: first.limits,
    limitsDiffer: all.some((r) => JSON.stringify(r.limits) !== JSON.stringify(first.limits)),
    counts: perKind((k) => all.reduce((n, r) => n + r.counts[k], 0)),
    samples: perKind((k) => [...new Set(all.flatMap((r) => r.samples[k]))].slice(0, 4)),
    events: tagged(parts, (r) => r.events).sort(newestFirst),
    totalEvents: all.reduce((n, r) => n + r.totalEvents, 0),
    rates: { actor: rates("actor"), staff: rates("staff") },
  };
}
