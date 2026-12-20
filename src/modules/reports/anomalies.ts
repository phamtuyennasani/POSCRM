import { depositRelations, depositSummary } from "@/modules/payments/deposit";
import "server-only";
import { prisma } from "@/lib/db";
import { formatMoney, formatQty, formatShortDate, formatSpan, formatTime } from "@/lib/format";
import { lineAmount, toMilli } from "@/lib/quantity";
import { getSettings } from "@/modules/settings/settings";
import type { SettingsMap } from "@/modules/settings/registry";
import { orderLabel, PLACE_SELECT, placeLabel, userNames } from "./sales";
import { cancelledItems } from "./losses";
import { resolvePeriod } from "./period";
import {
  ANOMALY_KINDS,
  compareRates,
  DRAWER_COUNT_MINUTES,
  type AnomalyEvent,
  type AnomalyKind,
  type AnomalyReport,
  type StaffRate,
} from "./ops-shared";

// Dấu hiệu bất thường (2.10.3, KE-HOACH 5.8): liệt kê để chủ quán xem lại, không kết luận ai sai.

type Window = { start: Date; end: Date };
type Cancelled = Awaited<ReturnType<typeof cancelledItems>>;

const minutesBetween = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / 60_000);

/** Đơn đã đóng thì mở được ở trang Hóa đơn; đơn còn mở, đã ghép thì không. */
function closedOrder(id: string, o: { code: string; status: string }): AnomalyEvent["order"] {
  return o.status === "COMPLETED" || o.status === "CANCELLED" ? { id, code: o.code } : null;
}

/** Hủy món sau lần in tạm tính đầu tiên; hủy cả đơn gom thành một dòng. */
async function cancelledAfterBill(rows: Cancelled): Promise<AnomalyEvent[]> {
  const hit = rows.filter((c) => c.afterBill);
  const who = await userNames(hit.flatMap((c) => [c.cancelledBy, c.cancelApprovedBy]));
  const groups = new Map<string, Cancelled>();
  hit.forEach((c, i) => {
    const key = c.wholeOrder ? c.orderId : `${c.orderId}-${i}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  });
  return [...groups.values()].map((list) => {
    const c = list[0];
    const amount = list.reduce((a, x) => a + x.amount, 0);
    const what = c.wholeOrder
      ? `Hủy cả đơn, ${list.length} món`
      : `Hủy ${formatQty(c.qty)}${c.byWeight ? ` ${c.unit}` : ""} ${c.name}`;
    return {
      kind: "CANCEL_AFTER_BILL",
      at: c.at.toISOString(),
      severe: true,
      place: placeLabel(c.order),
      detail: `${what} · ${formatMoney(amount)}đ · lý do: ${c.cancelReason?.trim() || "không ghi"}`,
      by: c.cancelledBy ? (who.get(c.cancelledBy) ?? null) : null,
      approvedBy: c.cancelApprovedBy ? (who.get(c.cancelApprovedBy) ?? null) : null,
      order: closedOrder(c.orderId, c.order),
    };
  });
}

/** Số tiền ghi trong nhật ký của một lần in tạm tính. */
function printedTotal(after: unknown): number | null {
  const v = (after as { tong?: unknown } | null)?.tong;
  return typeof v === "number" ? v : null;
}

/** In tạm tính từ N lần. Tổng tụt xuống mà không do khách trả lại món thì đánh dấu đỏ. */
async function manyBills(branchId: string, w: Window, s: SettingsMap): Promise<AnomalyEvent[]> {
  const inWindow = await prisma.auditLog.findMany({
    where: { branchId, action: "order.provisional", createdAt: { gte: w.start, lt: w.end } },
    select: { entityId: true },
    distinct: ["entityId"],
  });
  const ids = inWindow.flatMap((x) => (x.entityId ? [x.entityId] : []));
  if (!ids.length) return [];
  const logs = await prisma.auditLog.findMany({
    where: {
      branchId,
      entityType: "order",
      entityId: { in: ids },
      action: "order.provisional",
      createdAt: { lt: w.end },
    },
    select: { entityId: true, userName: true, after: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const byOrder = new Map<string, typeof logs>();
  for (const l of logs) byOrder.set(l.entityId!, [...(byOrder.get(l.entityId!) ?? []), l]);
  const many = [...byOrder].filter(([, l]) => l.length >= s["anomaly.provisionalPrints"]);
  if (!many.length) return [];
  const orders = await prisma.order.findMany({
    where: { branchId, id: { in: many.map(([id]) => id) } },
    select: {
      ...PLACE_SELECT,
      id: true,
      total: true,
      returns: { select: { itemId: true, quantity: true, createdAt: true } },
      items: { select: { id: true, unitPrice: true, modifierTotal: true } },
    },
  });
  return orders.map((o) => {
    const prints = byOrder.get(o.id)!;
    const last = prints.at(-1)!;
    const amounts = prints.map((x) => printedTotal(x.after)).filter((x): x is number => x != null);
    // Số tiền cuối cùng của đơn: đã thu, hoặc đang có trên đơn còn mở
    const final = o.status === "COMPLETED" || o.status === "OPEN" ? o.total : null;
    const steps = final == null ? amounts : [...amounts, final];
    const drop = steps.reduce((a, v, i) => a + (i ? Math.max(0, steps[i - 1] - v) : 0), 0);
    const returned = o.returns
      .filter((r) => r.createdAt > prints[0].createdAt)
      .reduce((a, r) => {
        const item = o.items.find((i) => i.id === r.itemId);
        return item ? a + lineAmount(item.unitPrice + item.modifierTotal, toMilli(r.quantity)) : a;
      }, 0);
    // Món trả lại kéo theo cả thuế cộng thêm, làm tròn nên chừa một ít
    const severe = drop - returned * 1.1 >= 1000;
    const shown =
      amounts.length > 5
        ? [...amounts.slice(0, 2).map(formatMoney), "…", formatMoney(amounts.at(-1)!)]
        : amounts.map(formatMoney);
    const parts = [`In ${prints.length} lần: ${shown.join(" → ")}đ`];
    if (final != null && final !== amounts.at(-1))
      parts.push(`${o.status === "COMPLETED" ? "thu" : "đơn đang là"} ${formatMoney(final)}đ`);
    if (returned > 0) parts.push("khách có trả lại món");
    return {
      kind: "MANY_BILLS",
      at: last.createdAt.toISOString(),
      severe,
      // Đơn đã ghép vào đơn khác không còn giữ bàn: ghi các bàn từng ngồi
      place: o.status === "MERGED" ? orderLabel(o) : placeLabel(o),
      detail: parts.join(" · "),
      by: last.userName,
      approvedBy: null,
      order: closedOrder(o.id, o),
    };
  });
}

/** Đơn mở quá lâu: tính tới lúc thu đủ, lúc hủy; đơn đang mở tính tới lúc xem. */
async function longOpen(
  branchId: string,
  w: Window,
  now: Date,
  s: SettingsMap,
): Promise<AnomalyEvent[]> {
  const limit = s["anomaly.openMinutes"];
  const window = { gte: w.start, lt: w.end };
  const live = w.start <= now && now < w.end;
  const rows = await prisma.order.findMany({
    where: {
      branchId,
      OR: [
        { status: "COMPLETED", completedAt: window },
        { status: "CANCELLED", cancelledAt: window },
        ...(live
          ? [
              {
                status: "OPEN" as const,
                openedAt: { lt: new Date(now.getTime() - limit * 60_000) },
              },
            ]
          : []),
      ],
    },
    select: {
      ...PLACE_SELECT,
      id: true,
      openedAt: true,
      total: true,
      paidTotal: true,
      ...depositRelations,
      staffId: true,
      createdBy: true,
    },
  });
  const long = rows.filter(
    (o) => minutesBetween(o.openedAt, o.completedAt ?? o.cancelledAt ?? now) > limit,
  );
  const who = await userNames(long.map((o) => o.staffId ?? o.createdBy));
  return long.map((o) => {
    const closed = o.completedAt ?? o.cancelledAt;
    const time = formatSpan(minutesBetween(o.openedAt, closed ?? now));
    const from = `${formatTime(o.openedAt)} ngày ${formatShortDate(o.openedAt)}`;
    const detail = !closed
      ? `Mở từ ${from}, đã ${time}, còn ${formatMoney(depositSummary(o).due)}đ chưa thu`
      : o.status === "COMPLETED"
        ? `Mở từ ${from}, ${time} sau mới thu ${formatMoney(o.total)}đ`
        : `Mở từ ${from}, ${time} sau thì hủy đơn`;
    const id = o.staffId ?? o.createdBy;
    return {
      kind: "LONG_OPEN",
      at: (closed ?? now).toISOString(),
      severe: false,
      place: placeLabel(o),
      detail,
      by: id ? (who.get(id) ?? null) : null,
      approvedBy: null,
      order: closedOrder(o.id, o),
    };
  });
}

/** Mở két không có giao dịch. Mở để đếm tiền rồi kết ca trong 30 phút là việc bình thường. */
async function drawerOpens(branchId: string, w: Window, now: Date): Promise<AnomalyEvent[]> {
  const logs = await prisma.auditLog.findMany({
    where: { branchId, action: "cash.drawer_open", createdAt: { gte: w.start, lt: w.end } },
    select: {
      entityType: true,
      entityId: true,
      reason: true,
      userName: true,
      approvedByName: true,
      createdAt: true,
    },
  });
  const counting = logs.filter((l) => l.entityType === "shift" && l.entityId);
  const shifts = counting.length
    ? await prisma.shift.findMany({
        where: { id: { in: [...new Set(counting.map((l) => l.entityId!))] } },
        select: { id: true, closedAt: true },
      })
    : [];
  return logs.flatMap((l) => {
    const count = l.entityType === "shift";
    if (count) {
      const closedAt = shifts.find((x) => x.id === l.entityId)?.closedAt ?? null;
      const until = new Date(l.createdAt.getTime() + DRAWER_COUNT_MINUTES * 60_000);
      if ((closedAt && closedAt <= until) || (!closedAt && now < until)) return [];
    }
    return [
      {
        kind: "DRAWER" as const,
        at: l.createdAt.toISOString(),
        severe: true,
        place: "Két tiền",
        detail: count
          ? `Mở két để đếm tiền kết ca, nhưng ${DRAWER_COUNT_MINUTES} phút sau chưa kết ca`
          : `Mở két không gắn hóa đơn nào · lý do: ${l.reason ?? "không ghi"}`,
        by: l.userName,
        approvedBy: l.approvedByName,
        order: null,
      },
    ];
  });
}

async function events(
  branchId: string,
  w: Window,
  s: SettingsMap,
  cancelled: Cancelled,
): Promise<AnomalyEvent[]> {
  const now = new Date();
  const lists = await Promise.all([
    cancelledAfterBill(cancelled),
    manyBills(branchId, w, s),
    longOpen(branchId, w, now, s),
    drawerOpens(branchId, w, now),
  ]);
  return lists.flat().sort((a, b) => b.at.localeCompare(a.at));
}

/** Tỷ lệ hủy món, giảm giá của từng người, theo người thao tác hoặc theo nhân viên phụ trách đơn. */
async function staffRates(
  branchId: string,
  w: Window,
  s: SettingsMap,
  cancelled: Cancelled,
): Promise<AnomalyReport["rates"]> {
  const orders = await prisma.order.findMany({
    where: { branchId, status: "COMPLETED", completedAt: { gte: w.start, lt: w.end } },
    select: {
      staffId: true,
      createdBy: true,
      orderDiscount: true,
      discount: { select: { createdBy: true } },
      items: {
        where: { parentId: null, status: { notIn: ["CANCELLED", "PENDING_CONFIRM"] } },
        select: { createdBy: true, amount: true, discount: true, discountBy: true },
      },
    },
  });
  type Row = Omit<
    StaffRate,
    "name" | "cancelTimes" | "discountTimes" | "cancelHigh" | "discountHigh"
  >;
  const actor = new Map<string, Row>();
  const staff = new Map<string, Row>();
  const row = (m: Map<string, Row>, id: string | null) => {
    const key = id ?? "";
    let r = m.get(key);
    if (!r) {
      r = {
        id,
        sold: 0,
        entered: 0,
        cancelCount: 0,
        cancelAmount: 0,
        discountCount: 0,
        discountAmount: 0,
      };
      m.set(key, r);
    }
    return r;
  };
  const sell = (r: Row, v: number) => {
    r.sold += v;
    r.entered += v;
  };
  const discount = (r: Row, v: number) => {
    r.discountCount += 1;
    r.discountAmount += v;
  };
  const cancel = (r: Row, v: number) => {
    r.cancelCount += 1;
    r.cancelAmount += v;
  };
  for (const o of orders) {
    const owner = row(staff, o.staffId ?? o.createdBy);
    for (const i of o.items) {
      sell(row(actor, i.createdBy), i.amount + i.discount);
      sell(owner, i.amount + i.discount);
      if (i.discount > 0) {
        discount(row(actor, i.discountBy), i.discount);
        discount(owner, i.discount);
      }
    }
    if (o.orderDiscount > 0) {
      discount(row(actor, o.discount?.createdBy ?? null), o.orderDiscount);
      discount(owner, o.orderDiscount);
    }
  }
  for (const c of cancelled) {
    const owner = row(staff, c.order.staffId ?? c.order.createdBy);
    row(actor, c.createdBy).entered += c.amount;
    owner.entered += c.amount;
    cancel(row(actor, c.cancelledBy), c.amount);
    cancel(owner, c.amount);
  }
  const who = await userNames([...actor.keys(), ...staff.keys()]);
  const finish = (m: Map<string, Row>): StaffRate[] => {
    const rows = [...m.values()];
    const times = s["anomaly.rateTimes"];
    const c = compareRates(
      rows.map((r) => ({ base: r.entered, count: r.cancelCount, amount: r.cancelAmount })),
      times,
    );
    const d = compareRates(
      rows.map((r) => ({ base: r.sold, count: r.discountCount, amount: r.discountAmount })),
      times,
    );
    return rows
      .map((r, i) => ({
        ...r,
        name: (r.id && who.get(r.id)) || "Không rõ nhân viên",
        cancelTimes: c[i].times,
        discountTimes: d[i].times,
        cancelHigh: c[i].high,
        discountHigh: d[i].high,
      }))
      .sort((a, b) => b.cancelAmount - a.cancelAmount || b.discountAmount - a.discountAmount);
  };
  return { actor: finish(actor), staff: finish(staff) };
}

export async function anomalyReport(branchId: string, raw: unknown): Promise<AnomalyReport> {
  const p = await resolvePeriod(branchId, raw);
  const s = await getSettings(branchId);
  const cancelled = await cancelledItems(branchId, p.start, p.end);
  const [list, rates] = await Promise.all([
    events(branchId, p, s, cancelled),
    staffRates(branchId, p, s, cancelled),
  ]);
  const of = (k: AnomalyKind) => list.filter((e) => e.kind === k);
  const perKind = <T>(f: (k: AnomalyKind) => T) =>
    Object.fromEntries(ANOMALY_KINDS.map((k) => [k, f(k)])) as Record<AnomalyKind, T>;
  return {
    from: p.from,
    to: p.to,
    today: p.today,
    generatedAt: new Date().toISOString(),
    limits: {
      prints: s["anomaly.provisionalPrints"],
      openMinutes: s["anomaly.openMinutes"],
      rateTimes: s["anomaly.rateTimes"],
    },
    counts: perKind((k) => of(k).length),
    samples: perKind((k) =>
      [
        ...new Set(
          of(k).map((e) => (k === "DRAWER" ? `${formatTime(e.at)} ${e.by ?? ""}`.trim() : e.place)),
        ),
      ].slice(0, 4),
    ),
    events: list,
    totalEvents: list.length,
    rates,
  };
}

/** Số sự việc của hôm nay, ghi cạnh mục "Dấu hiệu bất thường" ở menu Quản lý. */
export async function anomaliesToday(branchId: string): Promise<number> {
  const p = await resolvePeriod(branchId, {});
  const s = await getSettings(branchId);
  const cancelled = await cancelledItems(branchId, p.start, p.end);
  return (await events(branchId, p, s, cancelled)).length;
}
