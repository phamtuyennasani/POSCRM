import "server-only";
import { mapLimit } from "@/lib/map-limit";
import { prisma } from "@/lib/db";
import { businessDayRange } from "@/lib/business-day";
import { formatDate, formatTime } from "@/lib/format";
import { getSettings } from "@/modules/settings/settings";
import { isAdmin } from "@/modules/auth/permissions";

export async function branchStaff(branchId: string) {
  const [profiles, accounts] = await Promise.all([
    prisma.employee.findMany({
      where: { branchId },
      select: { id: true, userId: true, name: true, title: true, leftOn: true },
    }),
    prisma.userBranchRole.findMany({
      where: { branchId, user: { deletedAt: null }, role: { branchId, deletedAt: null } },
      select: {
        userId: true,
        user: {
          select: {
            displayName: true,
            username: true,
            active: true,
            _count: { select: { branchRoles: true } },
          },
        },
        role: { select: { name: true, code: true } },
      },
    }),
  ]);
  const byId = new Map(accounts.map((a) => [a.userId, a]));
  const linked = new Set(profiles.map((p) => p.userId));
  // Hồ sơ nhân sự và tài khoản đăng nhập có thể được lập độc lập.
  const people = profiles
    .filter((p) => p.leftOn === null)
    .map((p) => ({
      ...p,
      account: p.userId ? byId.get(p.userId) : undefined,
    }));
  for (const account of accounts) {
    if (!linked.has(account.userId) && account.user.active && !isAdmin(account.role.code))
      people.push({
        id: account.userId,
        leftOn: null,
        userId: account.userId,
        name: account.user.displayName,
        title: account.role.name,
        account,
      });
  }
  return people
    .filter((p) => !p.account || !isAdmin(p.account.role.code))
    .map((p) => ({
      branchId,
      id: p.id,
      userId: p.userId,
      name: p.name,
      title: p.title,
      username: p.account?.user.username ?? null,
      multiAssigned: (p.account?.user._count.branchRoles ?? 0) > 1,
      role: p.account?.role.name ?? null,
      active: !p.userId || !!p.account?.user.active,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

async function metrics(branchId: string, from: string, to: string) {
  const settings = await getSettings(branchId);
  const zone = settings["day.timezone"];
  const span = (cutoff: string) => ({
    gte: businessDayRange(from, cutoff, zone).start,
    lt: businessDayRange(to, cutoff, zone).end,
  });
  // Cùng mốc với báo cáo bán hàng. Lịch hẹn luôn theo ngày trên lịch của khách.
  const [sales, refunds, bookings, ingredients, balances, pending, staff] = await Promise.all([
    prisma.order.aggregate({
      where: { branchId, status: "COMPLETED", completedAt: span(settings["day.cutoff"]) },
      _count: true,
      _sum: { total: true },
    }),
    prisma.refund.aggregate({
      where: { branchId, businessDay: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
    prisma.reservation.findMany({
      where: { branchId, status: "BOOKED", startAt: span("00:00") },
      orderBy: { startAt: "asc" },
      select: {
        id: true,
        startAt: true,
        guests: true,
        customer: { select: { name: true, phone: true } },
        table: { select: { name: true } },
        deposits: { where: { branchId }, select: { amount: true } },
      },
    }),
    prisma.ingredient.findMany({
      where: { branchId },
      select: { id: true, code: true, name: true, unit: true, minMilli: true },
      orderBy: { name: "asc" },
    }),
    prisma.stockMovement.groupBy({
      by: ["ingredientId"],
      where: { branchId },
      _sum: { qtyMilli: true, value: true },
    }),
    prisma.stockEvent.count({ where: { branchId, postedAt: null } }),
    branchStaff(branchId),
  ]);
  const sums = new Map(balances.map((r) => [r.ingredientId, r._sum]));
  const inventory = ingredients.map((i) => {
    const balance = sums.get(i.id);
    const qty = Number(balance?.qtyMilli ?? 0),
      min = Number(i.minMilli);
    return {
      branchId,
      id: i.id,
      code: i.code,
      name: i.name,
      unit: i.unit,
      qty,
      min,
      value: Number(balance?.value ?? 0),
      low: qty <= 0 || qty < min,
    };
  });
  const appointments = bookings.map((r) => ({
    id: r.id,
    branchId,
    start: +r.startAt,
    date: formatDate(r.startAt, zone),
    time: formatTime(r.startAt, zone),
    guests: r.guests,
    name: r.customer.name,
    phone: r.customer.phone,
    table: r.table?.name ?? "Chờ xếp bàn",
    deposit: r.deposits.reduce((n, d) => n + d.amount, 0),
  }));
  const gross = sales._sum.total ?? 0,
    refunded = refunds._sum.amount ?? 0;
  return {
    branchId,
    inventory,
    appointments,
    staff,
    totals: {
      orders: sales._count,
      gross,
      refunded,
      net: gross - refunded,
      bookings: appointments.length,
      guests: appointments.reduce((n, r) => n + r.guests, 0),
      stockValue: inventory.reduce((n, r) => n + r.value, 0),
      low: inventory.filter((i) => i.low).length,
      pending,
      employees: staff.length,
    },
  };
}

// Chỉ gọi với danh sách đã kiểm tra quyền quản trị trong branchDesk.
export async function branchReport(ids: string[], from: string, to: string) {
  const rows = await mapLimit(ids, (id) => metrics(id, from, to));
  const totals = rows.reduce(
    (sum, row) => {
      for (const k of Object.keys(row.totals) as (keyof typeof row.totals)[])
        sum[k] += row.totals[k];
      return sum;
    },
    {
      orders: 0,
      gross: 0,
      refunded: 0,
      net: 0,
      bookings: 0,
      guests: 0,
      stockValue: 0,
      low: 0,
      pending: 0,
      employees: 0,
    },
  );
  const staff = rows.flatMap((r) => r.staff);
  // Giữ các dòng theo từng nơi để admin xử lý phân công cũ, tổng chỉ đếm mỗi người một lần.
  totals.employees = new Set(staff.map((p) => p.userId ?? p.id)).size;
  return {
    totals,
    rows: rows.map((r) => ({ branchId: r.branchId, ...r.totals })),
    appointments: rows.flatMap((r) => r.appointments).sort((a, b) => a.start - b.start),
    inventory: rows.flatMap((r) => r.inventory),
    staff,
  };
}
