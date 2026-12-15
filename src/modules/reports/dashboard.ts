import "server-only";
import { prisma } from "@/lib/db";
import { businessDay } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { computeSummary } from "@/modules/shifts/shifts";
import { shiftName } from "@/modules/shifts/shared";
import { dayRange, rangeReport, today } from "./sales";
import { addDays, DASHBOARD_RANGE_LABEL, type Dashboard, type DashboardRange } from "./shared";

// Trang Tổng quan (1B.5.4, KE-HOACH 5.8): doanh thu, bàn đang dùng, khách, món bán chạy,
// hủy món theo lý do, doanh thu 14 ngày, tiền mặt lý thuyết của ca đang mở.

function rangeDays(range: DashboardRange, day: string): { from: string; to: string } {
  switch (range) {
    case "yesterday":
      return { from: addDays(day, -1), to: addDays(day, -1) };
    case "7d":
      return { from: addDays(day, -6), to: day };
    case "month":
      return { from: `${day.slice(0, 8)}01`, to: day };
    default:
      return { from: day, to: day };
  }
}

export async function dashboard(branchId: string, range: DashboardRange): Promise<Dashboard> {
  const s = await getSettings(branchId);
  const now = new Date();
  const day = await today(branchId);
  const days = rangeDays(range, day);
  const report = await rangeReport(branchId, days.from, days.to);

  // Hôm nay so với cùng thứ tuần trước, tính tới cùng giờ
  let compare: Dashboard["compare"] = null;
  if (range === "today") {
    const { start } = await dayRange(branchId, addDays(day, -7));
    const until = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
    const agg = await prisma.order.aggregate({
      where: { branchId, status: "COMPLETED", completedAt: { gte: start, lt: until } },
      _sum: { total: true },
    });
    compare = { revenue: agg._sum.total ?? 0, label: "cùng thứ tuần trước, cùng giờ" };
  }

  // Bàn đang dùng, khách đang ngồi
  const [busyTables, totalTables, seated] = await Promise.all([
    prisma.orderTable.findMany({
      where: { releasedAt: null, order: { branchId, status: "OPEN" } },
      select: { tableId: true },
      distinct: ["tableId"],
    }),
    prisma.diningTable.count({ where: { branchId, active: true, deletedAt: null } }),
    prisma.order.aggregate({
      where: { branchId, status: "OPEN", type: "DINE_IN" },
      _sum: { guestCount: true },
    }),
  ]);

  // Doanh thu 14 ngày bán hàng gần nhất (hôm nay đang bán dở)
  const first = addDays(day, -13);
  const { start: since } = await dayRange(branchId, first);
  const done = await prisma.order.findMany({
    where: { branchId, status: "COMPLETED", completedAt: { gte: since } },
    select: { completedAt: true, total: true },
  });
  const daily: Dashboard["daily"] = Array.from({ length: 14 }, (_, i) => ({
    day: addDays(first, i),
    revenue: 0,
    receipts: 0,
    partial: i === 13,
  }));
  for (const o of done) {
    const d = businessDay(o.completedAt!, s["day.cutoff"], s["day.timezone"]);
    const slot = daily.find((x) => x.day === d);
    if (slot) {
      slot.revenue += o.total;
      slot.receipts += 1;
    }
  }

  const shift = await prisma.shift.findFirst({ where: { branchId, openSlot: 1 } });
  const expectedCash = shift
    ? {
        shift: shiftName(shift.dayIndex, shift.businessDay),
        amount: (await computeSummary(prisma, branchId, shift)).expectedCash,
      }
    : null;

  return {
    range,
    label: DASHBOARD_RANGE_LABEL[range],
    days,
    generatedAt: now.toISOString(),
    cutoff: s["day.cutoff"],
    report,
    compare,
    tables: { busy: busyTables.length, total: totalTables },
    seated: seated._sum.guestCount ?? 0,
    daily,
    expectedCash,
  };
}
