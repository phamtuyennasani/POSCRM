import "server-only";
import { prisma } from "@/lib/db";
import { businessDay, localParts, parseCutoff } from "@/lib/business-day";
import { toMilli } from "@/lib/quantity";
import { getSettings } from "@/modules/settings/settings";
import { channelKey, closingSeats, PLACE_SELECT, userNames } from "./sales";
import { resolvePeriod } from "./period";
import { addDays, ORDER_TYPE_LABEL } from "./shared";
import {
  periodDays,
  weekdayOf,
  type ChannelSalesRow,
  type ItemSalesRow,
  type SalesAnalysis,
  type StaffSalesRow,
  type TableSalesRow,
  type TimeRow,
} from "./ops-shared";

// Bán hàng theo kỳ (2.10.1) và tiền còn lại theo kênh (2.10.4), KE-HOACH 5.8. Mọi cách xem đều
// cộng từ cùng một tập hóa đơn (đơn thu đủ tiền trong kỳ) nên tổng nào cũng bằng doanh thu.

const NO_STAFF = "Không rõ nhân viên";
const OUTSIDE_MENU = "Ngoài thực đơn";

function timeRows(keys: string[]) {
  const rows = new Map<string, TimeRow>(
    keys.map((key) => [key, { key, receipts: 0, guests: 0, revenue: 0, refunds: 0, days: 0 }]),
  );
  return {
    add(key: string, o: { guestCount: number; total: number }) {
      const r = rows.get(key);
      if (!r) return;
      r.receipts += 1;
      r.guests += o.guestCount;
      r.revenue += o.total;
    },
    refund(key: string, amount: number) {
      const r = rows.get(key);
      if (r) r.refunds += amount;
    },
    days(key: string, n = 1) {
      const r = rows.get(key);
      if (r) r.days += n;
    },
    list: () => [...rows.values()],
  };
}

export async function salesAnalysis(branchId: string, raw: unknown): Promise<SalesAnalysis> {
  const p = await resolvePeriod(branchId, raw);
  const s = await getSettings(branchId);
  const cutoff = s["day.cutoff"];
  const tz = s["day.timezone"];
  const paid = {
    branchId,
    status: "COMPLETED" as const,
    completedAt: { gte: p.start, lt: p.end },
  };
  const [orders, lines, payments, refunds, receivables] = await Promise.all([
    prisma.order.findMany({
      where: paid,
      select: {
        ...PLACE_SELECT,
        total: true,
        guestCount: true,
        staffId: true,
        createdBy: true,
        openedAt: true,
      },
    }),
    prisma.orderItem.findMany({
      where: { parentId: null, status: { notIn: ["CANCELLED", "PENDING_CONFIRM"] }, order: paid },
      select: {
        productId: true,
        name: true,
        unit: true,
        byWeight: true,
        quantity: true,
        returnedQty: true,
        discount: true,
        amount: true,
      },
    }),
    prisma.payment.findMany({
      where: { voidedAt: null, order: paid },
      select: { createdBy: true, amount: true },
    }),
    prisma.refund.findMany({
      where: { branchId, businessDay: { gte: p.from, lte: p.to } },
      select: {
        amount: true,
        businessDay: true,
        order: { select: { type: true, channelName: true } },
      },
    }),
    prisma.appReceivable.findMany({
      where: { branchId, businessDay: { gte: p.from, lte: p.to } },
      select: {
        commission: true,
        fee: true,
        order: { select: { type: true, channelName: true } },
      },
    }),
  ]);

  // Theo thời gian: khung đủ mọi ngày, giờ, thứ, tháng của kỳ để ngày nghỉ vẫn hiện 0
  const days = Array.from({ length: periodDays(p) }, (_, i) => addDays(p.from, i));
  const firstHour = parseCutoff(cutoff).hour;
  const hours = Array.from({ length: 24 }, (_, i) => String((firstHour + i) % 24));
  const byDay = timeRows(days);
  const byHour = timeRows(hours);
  const byWeekday = timeRows(["1", "2", "3", "4", "5", "6", "0"]);
  const byMonth = timeRows([...new Set(days.map((d) => d.slice(0, 7)))]);
  const elapsed = days.filter((d) => d <= p.today); // ngày chưa tới không tính vào trung bình
  for (const h of hours) byHour.days(h, elapsed.length);
  for (const d of elapsed) {
    byDay.days(d);
    byWeekday.days(String(weekdayOf(d)));
    byMonth.days(d.slice(0, 7));
  }

  const who = await userNames([
    ...orders.map((o) => o.staffId ?? o.createdBy),
    ...payments.map((x) => x.createdBy),
  ]);
  const staff = new Map<string, StaffSalesRow>();
  const staffOf = (id: string | null) => {
    const key = id && who.has(id) ? id : "";
    let r = staff.get(key);
    if (!r) {
      const name = who.get(key) ?? NO_STAFF;
      r = { id: key || null, name, receipts: 0, guests: 0, revenue: 0, collected: 0 };
      staff.set(key, r);
    }
    return r;
  };
  const tables = new Map<string, TableSalesRow>();
  const channels = new Map<string, ChannelSalesRow>();
  const channelOf = (o: { type: string; channelName: string | null }) => {
    const key = channelKey(o);
    let r = channels.get(key);
    if (!r) {
      r = {
        key,
        label: o.channelName ?? ORDER_TYPE_LABEL[o.type] ?? o.type,
        app: !!o.channelName,
        receipts: 0,
        revenue: 0,
        refunds: 0,
        commission: 0,
        fee: 0,
        remain: 0,
      };
      channels.set(key, r);
    }
    return r;
  };

  for (const o of orders) {
    const at = o.completedAt!;
    const day = businessDay(at, cutoff, tz);
    byDay.add(day, o);
    byMonth.add(day.slice(0, 7), o);
    byWeekday.add(String(weekdayOf(day)), o);
    byHour.add(String(localParts(at, tz).hour), o);

    const person = staffOf(o.staffId ?? o.createdBy);
    person.receipts += 1;
    person.guests += o.guestCount;
    person.revenue += o.total;

    const channel = channelOf(o);
    channel.receipts += 1;
    channel.revenue += o.total;

    // Đơn nhiều bàn tính cho bàn chính (quyết định 87)
    const seat = closingSeats(o)[0]?.table ?? null;
    const away = o.channelName ? "Đơn app" : (ORDER_TYPE_LABEL[o.type] ?? o.type);
    const key = seat?.id ?? `-${away}`;
    const t = tables.get(key) ?? {
      areaId: seat?.area.id ?? null,
      area: seat?.area.name ?? away,
      table: seat?.name ?? null,
      receipts: 0,
      guests: 0,
      revenue: 0,
      minutes: 0,
    };
    t.receipts += 1;
    t.guests += o.guestCount;
    t.revenue += o.total;
    t.minutes += Math.max(0, Math.round((at.getTime() - o.openedAt.getTime()) / 60_000));
    tables.set(key, t);
  }
  for (const x of payments) staffOf(x.createdBy).collected += x.amount;
  for (const r of refunds) {
    byDay.refund(r.businessDay, r.amount);
    byMonth.refund(r.businessDay.slice(0, 7), r.amount);
    channelOf(r.order).refunds += r.amount;
  }
  for (const r of receivables) {
    const c = channelOf(r.order);
    c.commission += r.commission;
    c.fee += r.fee;
  }
  for (const c of channels.values()) c.remain = c.revenue - c.refunds - c.commission - c.fee;

  // Món: gộp theo tên đã chụp lúc gọi; nhóm lấy theo thực đơn hiện tại
  const productIds = [...new Set(lines.flatMap((l) => (l.productId ? [l.productId] : [])))];
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, category: { select: { name: true } } },
      })
    : [];
  const groupOf = new Map(products.map((x) => [x.id, x.category?.name ?? "Chưa có nhóm"]));
  const items = new Map<string, ItemSalesRow>();
  for (const l of lines) {
    const key = `${l.name}\u0000${l.unit}\u0000${l.byWeight ? 1 : 0}`;
    const it = items.get(key) ?? {
      name: l.name,
      group: OUTSIDE_MENU,
      unit: l.unit,
      byWeight: l.byWeight,
      qty: 0,
      discount: 0,
      amount: 0,
    };
    if (it.group === OUTSIDE_MENU && l.productId) it.group = groupOf.get(l.productId) ?? it.group;
    it.qty += Math.max(0, toMilli(l.quantity) - toMilli(l.returnedQty));
    it.discount += l.discount;
    it.amount += l.amount;
    items.set(key, it);
  }

  const byRevenue = <T extends { revenue: number }>(a: T, b: T) => b.revenue - a.revenue;
  const channelRows = [...channels.values()].sort(byRevenue);
  const sum = (k: "revenue" | "refunds" | "commission" | "fee" | "remain") =>
    channelRows.reduce((a, c) => a + c[k], 0);
  return {
    from: p.from,
    to: p.to,
    today: p.today,
    cutoff,
    generatedAt: new Date().toISOString(),
    total: {
      receipts: orders.length,
      guests: orders.reduce((a, o) => a + o.guestCount, 0),
      revenue: sum("revenue"),
      refunds: sum("refunds"),
      itemsAmount: lines.reduce((a, l) => a + l.amount, 0),
      commission: sum("commission"),
      fee: sum("fee"),
      remain: sum("remain"),
    },
    byDay: byDay.list(),
    byHour: byHour.list(),
    byWeekday: byWeekday.list(),
    byMonth: byMonth.list(),
    staff: [...staff.values()].sort((a, b) => b.revenue - a.revenue || b.collected - a.collected),
    items: [...items.values()]
      .filter((i) => i.qty > 0 || i.amount > 0)
      .sort((a, b) => b.amount - a.amount || b.qty - a.qty || a.name.localeCompare(b.name, "vi")),
    tables: [...tables.values()].sort(byRevenue),
    channels: channelRows,
  };
}
