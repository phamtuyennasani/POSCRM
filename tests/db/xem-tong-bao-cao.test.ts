import { beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ALL_BRANCHES, BRANCH_HEADER } from "@/lib/branch-scope";
import { DEFAULT_ROLES, type Scope } from "@/modules/auth/permissions";
import { createSession } from "@/modules/auth/session";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { dayReport, today } from "@/modules/reports/sales";
import { addDays, type Dashboard, type SalesReport } from "@/modules/reports/shared";
import type { AnomalyReport, LossReport, SalesAnalysis } from "@/modules/reports/ops-shared";
import type { Snapshot } from "@/modules/extensions/assistant";
import * as salesRoute from "@/app/api/reports/sales/route";
import * as lossesRoute from "@/app/api/reports/losses/route";
import * as anomaliesRoute from "@/app/api/reports/anomalies/route";
import * as dayRoute from "@/app/api/reports/day/route";
import * as shiftsRoute from "@/app/api/reports/shifts/route";
import * as shiftRoute from "@/app/api/reports/shift/[id]/route";
import * as dashboardRoute from "@/app/api/reports/dashboard/route";
import * as assistantRoute from "@/app/api/admin/tro-ly/route";
import { ensureSeed, loginAs, noParams, params, request } from "./helpers";

// Báo cáo của trang Quản lý xem gộp mọi chi nhánh (quyết định 146, 152): số xem tất cả là tổng từng nơi, màn hình
// không liệt kê chi nhánh 1, chi nhánh 2; tệp Excel giữ dòng chi tiết có ghi chi nhánh. Không lẫn chi nhánh của
// người khác; lệnh ghi (in, trợ lý) phải gửi tới một chi nhánh.
// Số liệu dựng thẳng vào "hôm qua" của ba chi nhánh riêng của bài này: nhà và hồ cùng một chủ, và một quán của
// người khác. Chủ quán cũng là người dùng riêng, để các bài khác tạo thêm chi nhánh cho "minh" không làm lệch số.

type Handler<P = Record<string, string>> = (
  req: Request,
  ctx: { params: Promise<P> },
) => Promise<Response>;

let home = "";
let lake = "";
let far = "";
let owner = "";
let thu = "";
let token = "";
let D = "";
const shift: Record<string, string> = {};
const HOME_NAME = "Xem Tổng A Nhà";
const LAKE_NAME = "Xem Tổng B Hồ";

const at = (hhmm: string) => new Date(`${D}T${hhmm}:00+07:00`);
const as = (branch?: string, extra: Record<string, string> = {}) => ({
  token,
  headers: { ...(branch ? { [BRANCH_HEADER]: branch } : {}), ...extra },
});
const period = () => `?from=${D}&to=${D}`;

async function read<T>(GET: Handler, url: string, branch?: string): Promise<T> {
  const res = await GET(request(url, as(branch)), noParams);
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

async function sheets(res: Response) {
  expect(res.headers.get("content-type")).toContain("spreadsheetml");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await res.arrayBuffer()) as never);
  /** Các dòng của một trang tính, mỗi dòng là mảng chữ trong từng ô. */
  return (name: string) => {
    const rows: string[][] = [];
    wb.getWorksheet(name)!.eachRow((r) => {
      const cells: string[] = [];
      r.eachCell({ includeEmpty: true }, (c) => cells.push(c.text));
      rows.push(cells);
    });
    return rows;
  };
}

interface Line {
  name: string;
  price: number;
  qty: number;
  discount?: number;
  /** Món đã gửi bếp rồi hủy: không tính vào tiền hàng */
  cancelled?: string;
}

/** Một đơn mang về đã thu đủ lúc `hhmm` hôm qua, thu tiền mặt trong ca của chi nhánh. */
async function paidOrder(
  branchId: string,
  code: string,
  hhmm: string,
  staffId: string,
  lines: Line[],
  opts: { provisional?: string } = {},
) {
  const done = at(hhmm);
  const sold = lines.filter((l) => !l.cancelled);
  const total = sold.reduce((sum, l) => sum + l.price * l.qty - (l.discount ?? 0), 0);
  const cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!;
  const order = await prisma.order.create({
    data: {
      branchId,
      code,
      type: "TAKEAWAY",
      status: "COMPLETED",
      paymentStatus: "PAID",
      businessDay: D,
      guestCount: 2,
      staffId,
      createdBy: staffId,
      shiftId: shift[branchId],
      openedAt: new Date(done.getTime() - 30 * 60_000),
      completedAt: done,
      firstProvisionalAt: opts.provisional ? at(opts.provisional) : null,
      itemsTotal: total,
      total,
      paidTotal: total,
    },
  });
  await prisma.payment.create({
    data: {
      branchId,
      orderId: order.id,
      methodId: cash.id,
      kind: cash.kind,
      methodName: cash.name,
      amount: total,
      shiftId: shift[branchId],
      businessDay: D,
      createdBy: staffId,
      createdAt: done,
    },
  });
  for (const l of lines)
    await prisma.orderItem.create({
      data: {
        orderId: order.id,
        name: l.name,
        unit: "phần",
        unitPrice: l.price,
        quantity: l.qty,
        discount: l.discount ?? 0,
        discountBy: l.discount ? staffId : null,
        discountReason: l.discount ? "Khách quen" : null,
        amount: l.price * l.qty - (l.discount ?? 0),
        createdBy: staffId,
        sentAt: new Date(done.getTime() - 25 * 60_000),
        ...(l.cancelled
          ? {
              status: "CANCELLED" as const,
              cancelReason: "Khách đổi ý",
              cancelledBy: staffId,
              cancelledAt: at(l.cancelled),
            }
          : { status: "SERVED" as const }),
      },
    });
  return order;
}

async function closedShift(branchId: string) {
  const row = await prisma.shift.create({
    data: {
      branchId,
      code: "CA-XT0001",
      businessDay: D,
      dayIndex: 1,
      status: "CLOSED",
      openedBy: owner,
      openedAt: at("08:00"),
      closedBy: owner,
      closedAt: at("22:00"),
      openingCash: 500_000,
    },
  });
  shift[branchId] = row.id;
}

const voucher = (branchId: string, kind: "IN" | "OUT", amount: number) =>
  prisma.cashTransaction.create({
    data: {
      branchId,
      shiftId: shift[branchId],
      // Hai chi nhánh đánh số phiếu riêng nên mã trùng nhau là chuyện thường
      code: "PX-XT0001",
      kind,
      category: kind === "OUT" ? "Mua đá" : "Thu khác",
      amount,
      businessDay: D,
      createdBy: owner,
      createdAt: at("10:00"),
    },
  });

/** Chi nhánh mới với đủ vai trò mặc định; `ownerId` là người làm chủ quán ở đó. */
async function newBranch(code: string, name: string, ownerId?: string) {
  const branch = await prisma.branch.create({ data: { code, name } });
  for (const [roleCode, def] of Object.entries(DEFAULT_ROLES)) {
    const role = await prisma.role.create({
      data: {
        branchId: branch.id,
        code: roleCode,
        name: def.name,
        isSystem: roleCode === "OWNER",
        permissions: {
          create: Object.entries(def.grants).map(([permission, scope]) => ({
            permission,
            scope: scope as Scope,
          })),
        },
      },
    });
    if (roleCode === "OWNER" && ownerId)
      await prisma.userBranchRole.create({
        data: { branchId: branch.id, userId: ownerId, roleId: role.id },
      });
  }
  return branch.id;
}

beforeAll(async () => {
  await ensureSeed();
  const user = (username: string, displayName: string) =>
    prisma.user.create({ data: { username, displayName } });
  owner = (await user("chu.xemtong", "Chủ Tổng")).id;
  thu = (await user("thu.xemtong", "Thu Tổng")).id;
  home = await newBranch("XTA", HOME_NAME, owner);
  lake = await newBranch("XTB", LAKE_NAME, owner);
  far = await newBranch("XTC", "Quán người khác");
  token = (await createSession({ branchId: home, userId: owner, hours: 1 })).token;
  D = addDays(await today(home), -1);
  for (const b of [home, lake, far]) await closedShift(b);

  // Nhà: 300.000đ, có giảm giá món và một món hủy trước khi in tạm tính
  await paidOrder(home, "XT-H1", "12:00", owner, [
    { name: "XT phở", price: 100_000, qty: 2 },
    { name: "XT bia", price: 55_000, qty: 2, discount: 10_000 },
    { name: "XT bia", price: 50_000, qty: 1, cancelled: "11:50" },
  ]);
  await voucher(home, "OUT", 30_000);
  // Hồ: 120.000đ + 80.000đ, một món hủy sau khi in tạm tính, một phiếu hoàn 30.000đ
  await paidOrder(lake, "XT-L1", "13:00", owner, [{ name: "XT phở", price: 120_000, qty: 1 }]);
  const refunded = await paidOrder(
    lake,
    "XT-L2",
    "19:00",
    thu,
    [
      { name: "XT nem", price: 80_000, qty: 1 },
      { name: "XT nem", price: 40_000, qty: 1, cancelled: "18:50" },
    ],
    { provisional: "18:40" },
  );
  await voucher(lake, "IN", 20_000);
  const cash = (await ensurePaymentMethods(lake)).find((m) => m.kind === "CASH")!;
  await prisma.refund.create({
    data: {
      branchId: lake,
      code: "PH-XT0001",
      orderId: refunded.id,
      shiftId: shift[lake],
      businessDay: D,
      methodId: cash.id,
      kind: cash.kind,
      methodName: cash.name,
      amount: 30_000,
      reason: "Món nguội",
      createdBy: owner,
      createdAt: at("19:30"),
    },
  });
  // Quán người khác: không bao giờ được lẫn vào
  await paidOrder(far, "XT-F1", "12:30", owner, [{ name: "XT phở", price: 999_000, qty: 1 }]);
}, 60_000);

describe("báo cáo theo kỳ xem tất cả chi nhánh", () => {
  it("bán hàng theo kỳ: tổng bằng từng nơi cộng lại, không lẫn chi nhánh của người khác", async () => {
    const url = "/api/reports/sales" + period();
    const [a, b, all] = await Promise.all(
      [home, lake, ALL_BRANCHES].map((x) => read<SalesAnalysis>(salesRoute.GET, url, x)),
    );
    expect([a.total.revenue, b.total.revenue]).toEqual([300_000, 200_000]);
    for (const k of Object.keys(all.total) as (keyof SalesAnalysis["total"])[])
      expect(all.total[k]).toBe(a.total[k] + b.total[k]);
    expect(all.total).toMatchObject({ receipts: 3, revenue: 500_000, refunds: 30_000 });
    // Mọi cách xem theo thời gian vẫn cộng đủ doanh thu, số ngày của kỳ không bị nhân đôi
    for (const rows of [all.byDay, all.byHour, all.byWeekday, all.byMonth])
      expect(rows.reduce((sum, r) => sum + r.revenue, 0)).toBe(500_000);
    expect(all.byDay).toMatchObject([{ key: D, receipts: 3, days: 1, refunds: 30_000 }]);
    expect(all.byHour).toHaveLength(24);
    // Nhân viên gộp theo người, món gộp theo tên, kênh gộp theo kênh
    expect(all.staff.map((s) => [s.name, s.receipts, s.revenue, s.collected])).toEqual([
      ["Chủ Tổng", 2, 420_000, 420_000],
      ["Thu Tổng", 1, 80_000, 80_000],
    ]);
    expect(all.items.map((i) => [i.name, i.qty, i.amount, i.discount])).toEqual([
      ["XT phở", 3000, 320_000, 0],
      ["XT bia", 2000, 100_000, 10_000],
      ["XT nem", 1000, 80_000, 0],
    ]);
    expect(all.channels).toMatchObject([{ key: "TAKEAWAY", receipts: 3, revenue: 500_000 }]);
    // Khu vực trùng tên ở hai nơi cộng thành một dòng, không dòng nào mang mã chi nhánh
    expect(all.tables.map((t) => [t.branchId, t.area, t.revenue])).toEqual([
      [undefined, "Mang về", 500_000],
    ]);
    expect(a.tables[0].branchId).toBeUndefined();
    // Không gửi chi nhánh (màn bán hàng, app) thì vẫn là chi nhánh đăng nhập như trước
    expect((await read<SalesAnalysis>(salesRoute.GET, url)).total).toEqual(a.total);
  });

  it("hủy, giảm, hoàn: tiền cộng lại, lý do và người làm gộp chung, từng lần hủy vẫn ghi chi nhánh", async () => {
    const url = "/api/reports/losses" + period();
    const [a, b, all] = await Promise.all(
      [home, lake, ALL_BRANCHES].map((x) => read<LossReport>(lossesRoute.GET, url, x)),
    );
    expect(all.revenue).toBe(a.revenue + b.revenue);
    expect(all.cancels).toMatchObject({ count: 2, amount: 90_000, afterProvisional: 1 });
    expect(all.cancels.byReason).toEqual([{ name: "Khách đổi ý", count: 2, amount: 90_000 }]);
    // Một người làm ở nhiều nơi là một dòng, nhận ra nhau bằng mã người dùng
    expect(all.cancels.byUser).toEqual([
      { id: owner, name: "Chủ Tổng", count: 1, amount: 50_000 },
      { id: thu, name: "Thu Tổng", count: 1, amount: 40_000 },
    ]);
    // Mới nhất trước, dòng nào của nơi nào
    expect(all.cancels.lines.map((l) => [l.branchId, l.order, l.amount, l.flag])).toEqual([
      [lake, "XT-L2", 40_000, "sau tạm tính"],
      [home, "XT-H1", 50_000, null],
    ]);
    expect(a.cancels.lines[0].branchId).toBeUndefined();
    expect(all.discounts).toMatchObject({ count: 1, amount: 10_000, items: 10_000, orders: 0 });
    expect(all.discounts.lines).toMatchObject([{ branchId: home, order: "XT-H1" }]);
    expect(all.refunds).toMatchObject({ count: 1, amount: 30_000 });
    expect(all.refunds.lines).toMatchObject([{ branchId: lake, reason: "Món nguội" }]);
    expect(all.refunds.byMethod).toMatchObject([{ count: 1, amount: 30_000 }]);
    expect(b.refunds.amount).toBe(30_000);
  });

  it("dấu hiệu bất thường: số sự việc cộng lại, tỷ lệ của nhân viên vẫn so trong từng chi nhánh", async () => {
    const url = "/api/reports/anomalies" + period();
    const [a, b, all] = await Promise.all(
      [home, lake, ALL_BRANCHES].map((x) => read<AnomalyReport>(anomaliesRoute.GET, url, x)),
    );
    expect([a.counts.CANCEL_AFTER_BILL, b.counts.CANCEL_AFTER_BILL]).toEqual([0, 1]);
    for (const k of Object.keys(all.counts) as (keyof AnomalyReport["counts"])[])
      expect(all.counts[k]).toBe(a.counts[k] + b.counts[k]);
    expect(all.totalEvents).toBe(a.totalEvents + b.totalEvents);
    expect(all.events).toHaveLength(all.totalEvents);
    expect(all.events.find((e) => e.kind === "CANCEL_AFTER_BILL")).toMatchObject({
      branchId: lake,
      by: "Thu Tổng",
    });
    expect(all.limitsDiffer).toBe(false);
    for (const basis of ["actor", "staff"] as const) {
      expect(all.rates[basis]).toHaveLength(a.rates[basis].length + b.rates[basis].length);
      const key = (r: { branchId?: string; id: string | null }) => `${r.branchId}:${r.id}`;
      expect(all.rates[basis].map(key).sort()).toEqual(
        [
          ...a.rates[basis].map((r) => key({ ...r, branchId: home })),
          ...b.rates[basis].map((r) => key({ ...r, branchId: lake })),
        ].sort(),
      );
    }
    // Chủ quán bán ở cả hai nơi: mỗi nơi một dòng với số của nơi đó
    const both = all.rates.actor.filter((r) => r.id === owner);
    expect(both.map((r) => [r.branchId, r.sold]).sort()).toEqual(
      [
        [home, 310_000],
        [lake, 120_000],
      ].sort(),
    );
  });

  it("Excel của xem tất cả có cột Chi nhánh ở dòng chi tiết và ghi nhật ký ở cả hai nơi", async () => {
    const file = (name: string, branch: string) =>
      ({ sales: salesRoute, losses: lossesRoute, anomalies: anomaliesRoute })[name]!.GET(
        request(`/api/reports/${name}${period()}&export=xlsx`, as(branch)),
        noParams,
      );
    const before = new Date();
    const losses = await sheets(await file("losses", ALL_BRANCHES));
    expect(losses("Từng lần hủy món")).toEqual([
      expect.arrayContaining(["Chi nhánh", "Lúc", "Đơn"]),
      expect.arrayContaining([LAKE_NAME, "XT-L2"]),
      expect.arrayContaining([HOME_NAME, "XT-H1"]),
    ]);
    expect(losses("Từng lần hủy món")[0][0]).toBe("Chi nhánh");
    expect(losses("Tổng hủy món")).toContainEqual(
      expect.arrayContaining(["Người làm", "Thu Tổng"]),
    );
    const sales = await sheets(await file("sales", ALL_BRANCHES));
    expect(sales("Phòng bàn").slice(0, 3)).toEqual([
      expect.arrayContaining(["Chi nhánh", "Khu vực"]),
      expect.arrayContaining([HOME_NAME, "Mang về"]),
      expect.arrayContaining([LAKE_NAME, "Mang về"]),
    ]);
    const odd = await sheets(await file("anomalies", ALL_BRANCHES));
    expect(odd("Sự việc")[0][0]).toBe("Chi nhánh");
    expect(odd("Sự việc")).toContainEqual(expect.arrayContaining([LAKE_NAME, "Thu Tổng"]));
    // Lọc một chi nhánh thì tệp như cũ, không có cột Chi nhánh
    const one = await sheets(await file("losses", lake));
    expect(one("Từng lần hủy món")[0]).not.toContain("Chi nhánh");
    expect(one("Từng lần hủy món")).toHaveLength(2);
    const logs = await prisma.auditLog.findMany({
      where: {
        action: "data.export",
        entityLabel: `Dấu hiệu bất thường ${D} đến ${D}`,
        createdAt: { gte: before },
      },
      select: { branchId: true },
    });
    expect(logs.map((l) => l.branchId).sort()).toEqual([home, lake].sort());
  });

  it("chi nhánh không làm chủ thì không xem được, gửi kèm tiêu đề hay địa chỉ đều bị chặn", async () => {
    for (const GET of [salesRoute.GET, lossesRoute.GET, anomaliesRoute.GET, dayRoute.GET]) {
      const byHeader = await GET(request("/api/reports/x" + period(), as(far)), noParams);
      expect(byHeader.status).toBe(403);
      const byUrl = await GET(request(`/api/reports/x${period()}&cn=${far}`, as()), noParams);
      expect(byUrl.status).toBe(403);
    }
    // Thu ngân không xem được số gộp
    const cashier = await loginAs("mai", "1111");
    const res = await salesRoute.GET(
      request("/api/reports/sales" + period(), {
        token: cashier,
        headers: { [BRANCH_HEADER]: ALL_BRANCHES },
      }),
      noParams,
    );
    expect(res.status).toBe(403);
  });
});

describe("báo cáo cuối ngày, Tổng quan, báo cáo ca", () => {
  it("báo cáo cuối ngày xem tất cả là một con số cộng lại, tệp Excel mới có từng dòng của từng nơi", async () => {
    const url = `/api/reports/day?day=${D}`;
    const get = (x: string) => read<{ report: SalesReport }>(dayRoute.GET, url, x);
    const [a, b, all] = (await Promise.all([home, lake, ALL_BRANCHES].map(get))).map(
      (r) => r.report,
    );
    const direct = await dayReport(home, D);
    expect(a).toMatchObject({ revenue: direct.revenue, receipts: 1, cash: null });
    expect(a.shifts.map((s) => [s.branchId, s.id])).toEqual([[undefined, shift[home]]]);
    expect(all).toMatchObject({ kind: "day", day: D, receipts: 3, revenue: 500_000 });
    for (const k of ["revenue", "netRevenue", "gross", "itemDiscount", "guests"] as const)
      expect(all[k]).toBe(a[k] + b[k]);
    expect(all.netRevenue).toBe(470_000);
    expect(all.byMethod).toMatchObject([{ kind: "CASH", amount: 500_000, count: 3 }]);
    expect(all.cancels).toMatchObject({ count: 2, amount: 90_000, afterProvisional: 1 });
    expect(all.vouchers).toMatchObject({ in: 20_000, out: 30_000 });
    expect(all.refunds).toMatchObject({ count: 1, amount: 30_000 });
    // Màn hình không nhận danh sách của từng nơi, chỉ nhận con số cộng lại
    expect(all.cash).toBeNull();
    expect([all.shifts, all.cancels.lines, all.vouchers.list, all.refunds.list]).toEqual([
      [],
      [],
      [],
      [],
    ]);
    expect(all.sums).toEqual({
      shifts: {
        count: 2,
        open: 0,
        receipts: 3,
        revenue: 500_000,
        expectedCash: a.shifts[0].expectedCash + b.shifts[0].expectedCash,
        off: 0,
        difference: 0,
      },
      vouchers: [
        { kind: "OUT", category: "Mua đá", count: 1, amount: 30_000 },
        { kind: "IN", category: "Thu khác", count: 1, amount: 20_000 },
      ],
      cancelledOrders: 0,
    });
    expect(a.sums).toBeUndefined();

    const file = await sheets(
      await dayRoute.GET(request(url + "&export=xlsx", as(ALL_BRANCHES)), noParams),
    );
    expect(file("Theo ca").map((r) => r[0])).toEqual(["Chi nhánh", HOME_NAME, LAKE_NAME]);
    expect(file("Thu chi").map((r) => r[0])).toEqual(["Chi nhánh", HOME_NAME, LAKE_NAME]);
    expect(file("Hủy món").map((r) => r[0])).toEqual(["Chi nhánh", HOME_NAME, LAKE_NAME]);
    expect(file("Hoàn tiền").map((r) => r[0])).toEqual(["Chi nhánh", LAKE_NAME]);
    const one = await sheets(await dayRoute.GET(request(url + "&export=xlsx", as(lake)), noParams));
    expect(one("Theo ca")[0][0]).toBe("Ca");
  });

  it("Tổng quan xem tất cả cộng doanh thu và số bàn của các nơi", async () => {
    const url = "/api/reports/dashboard?range=yesterday";
    const [a, b, all] = await Promise.all(
      [home, lake, ALL_BRANCHES].map((x) => read<Dashboard>(dashboardRoute.GET, url, x)),
    );
    expect(all.days).toEqual({ from: D, to: D });
    expect(all.report.revenue).toBe(500_000);
    expect(all.report.revenue).toBe(a.report.revenue + b.report.revenue);
    expect(all.tables.total).toBe(a.tables.total + b.tables.total);
    const denied = await dashboardRoute.GET(request(url, as(far)), noParams);
    expect(denied.status).toBe(403);
  });

  it("danh sách ca gộp ghi chi nhánh của từng ca; báo cáo ca và lệnh in theo đúng chi nhánh của ca", async () => {
    const list = (x?: string) =>
      read<{ shifts: { id: string; branchId?: string }[] }>(
        shiftsRoute.GET,
        "/api/reports/shifts",
        x,
      );
    const all = (await list(ALL_BRANCHES)).shifts;
    expect(all.map((s) => [s.id, s.branchId]).sort()).toEqual(
      [
        [shift[home], home],
        [shift[lake], lake],
      ].sort(),
    );
    // Lọc một nơi, hoặc không gửi chi nhánh, thì dòng giữ nguyên dạng cũ
    const one = (await list(lake)).shifts;
    expect(one.map((s) => s.id)).toEqual([shift[lake]]);
    expect(Object.keys(one[0]).sort()).toEqual(
      ["closedAt", "id", "name", "openedAt", "openedBy", "status"].sort(),
    );

    const row = all.find((s) => s.id === shift[lake])!;
    const open = (branch: string) =>
      shiftRoute.GET(request(`/api/reports/shift/${row.id}`, as(branch)), params({ id: row.id }));
    const mine = await open(row.branchId!);
    expect(mine.status).toBe(200);
    expect((await mine.json()).report).toMatchObject({ kind: "shift", revenue: 200_000 });
    // Ca của hồ mà hỏi ở nhà thì không có; xem tất cả thì phải nói rõ chi nhánh của ca
    expect((await open(home)).status).toBe(404);
    expect((await open(ALL_BRANCHES)).status).toBe(400);

    const print = (branch: string) =>
      shiftRoute.POST(
        request(`/api/reports/shift/${row.id}`, { ...as(branch), method: "POST" }),
        params({ id: row.id }),
      );
    expect((await print(ALL_BRANCHES)).status).toBe(400);
    expect((await print(row.branchId!)).status).toBe(200);
    const printed = await prisma.auditLog.findMany({
      where: { action: "report.print", branchId: { in: [home, lake] } },
      select: { branchId: true, userId: true },
    });
    expect(printed).toEqual([{ branchId: lake, userId: owner }]);
  });

  it("in báo cáo ngày khi đang xem tất cả bị từ chối, chọn một chi nhánh thì in ở nơi đó", async () => {
    const print = (branch: string) =>
      dayRoute.POST(request("/api/reports/day", { ...as(branch), body: { day: D } }), noParams);
    const refused = await print(ALL_BRANCHES);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.message).toContain("Chọn chi nhánh");
    expect((await print(lake)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: "report.print", branchId: home } })).toBe(
      0,
    );
    expect(await prisma.auditLog.count({ where: { action: "report.print", branchId: lake } })).toBe(
      2,
    );
  });
});

describe("trợ lý số liệu làm việc với một chi nhánh", () => {
  const ask = (branch: string) =>
    assistantRoute.POST(
      request("/api/admin/tro-ly", {
        ...as(branch),
        body: { text: "Doanh thu", from: D, to: D },
      }),
      noParams,
    );
  const schedule = (branch: string) =>
    assistantRoute.PUT(
      request("/api/admin/tro-ly", {
        ...as(branch, { "idempotency-key": newId() }),
        method: "PUT",
        body: { frequency: "daily", hour: 7, budget: 0 },
      }),
      noParams,
    );

  it("xem tất cả thì không hỏi, không lưu lịch được", async () => {
    expect((await ask(ALL_BRANCHES)).status).toBe(400);
    expect((await schedule(ALL_BRANCHES)).status).toBe(400);
    expect(await prisma.assistantConversation.count({ where: { userId: owner } })).toBe(0);
    expect(
      await prisma.extensionSetting.count({
        where: { name: "assistant", branchId: { in: [home, lake] } },
      }),
    ).toBe(0);
  });

  it("câu hỏi và lịch báo cáo ghi vào đúng chi nhánh đang lọc", async () => {
    const res = await ask(lake);
    expect(res.status).toBe(200);
    expect((await res.json()) as Snapshot).toMatchObject({ topic: "revenue", total: 200_000 });
    expect(
      await prisma.assistantConversation.findMany({
        where: { userId: owner },
        select: { branchId: true },
      }),
    ).toEqual([{ branchId: lake }]);
    expect((await schedule(lake)).status).toBe(200);
    expect(
      await prisma.extensionSetting.findMany({
        where: { name: "assistant", branchId: { in: [home, lake] } },
        select: { branchId: true, value: true },
      }),
    ).toEqual([{ branchId: lake, value: { frequency: "daily", hour: 7, budget: 0 } }]);
  });
});
