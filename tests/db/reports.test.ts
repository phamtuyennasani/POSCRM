import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import {
  addItems,
  cancelItem,
  cancelOrder,
  openOrder,
  sendToKitchen,
} from "@/modules/orders/orders";
import { setItemDiscount, setOrderDiscount } from "@/modules/orders/discounts";
import { collectPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods, updatePaymentMethod } from "@/modules/payments/methods";
import {
  closeShift,
  computeSummary,
  createCashTransaction,
  openShift,
} from "@/modules/shifts/shifts";
import { dayReport, shiftReport } from "@/modules/reports/sales";
import { listInvoices, getInvoice } from "@/modules/reports/invoices";
import { dashboard } from "@/modules/reports/dashboard";
import type { PrintBlock, PrintDoc } from "@/modules/printing/document";
import * as invoicesRoute from "@/app/api/invoices/route";
import * as invoiceRoute from "@/app/api/invoices/[id]/route";
import * as dayRoute from "@/app/api/reports/day/route";
import * as shiftReportRoute from "@/app/api/reports/shift/[id]/route";
import * as dashboardRoute from "@/app/api/reports/dashboard/route";
import { ensureSeed, loginAs, noParams, params, request, resetUser } from "./helpers";

// 1B.5 hóa đơn và báo cáo (KE-HOACH 5.8): T1B.15 và các quy tắc đi kèm.
// Dùng ngày bán hàng 20/11 và 21/11/2026 để không lẫn với đơn các bài khác thu "hôm nay".

let actor: ReturnType<typeof actorOf>;
let cashier: ReturnType<typeof actorOf>;
let ownerToken: string;
let cashierToken: string;
let saved: Awaited<ReturnType<typeof getSettings>>;
const ids: Record<string, string> = {};
const method: Record<"CASH" | "BANK" | "CARD" | "APP", string> = {
  CASH: "",
  BANK: "",
  CARD: "",
  APP: "",
};
let tables: string[] = [];
let used = 0;
const orders: Record<string, string> = {};
const shifts: Record<string, string> = {};

const D1 = "2026-11-20";
const D2 = "2026-11-21";
/** Giờ Việt Nam (UTC+7) → Date. */
const vn = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+07:00`);

async function asActor(username: string, secret: string) {
  const token = await loginAs(username, secret);
  const s = (await findSession(token))!;
  return { token, actor: actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null }) };
}

async function dineIn(lines: { productId: string; quantity?: number | string }[], guests = 2) {
  const o = await openOrder(actor, {
    type: "DINE_IN",
    tableIds: [tables[used++]],
    guestCount: guests,
  });
  await addItems(actor, o.id, null, lines);
  return o.id;
}

const pay = (orderId: string, kind: keyof typeof method, amount: number, extra = {}, who = actor) =>
  collectPayment(who, orderId, null, { methodId: method[kind], amount, ...extra });

async function total(orderId: string) {
  return (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).total;
}

async function closeOpen(by = actor) {
  const open = await prisma.shift.findFirst({ where: { branchId: actor.branchId, openSlot: 1 } });
  if (!open) return;
  const s = await computeSummary(prisma, actor.branchId, open);
  await closeShift(by, open.id, {
    expectedCash: s.expectedCash,
    countedCash: s.expectedCash,
    print: false,
  });
}

/** Dời thời điểm của đơn (thu đủ, hủy, hủy món) sang giờ đã định để thử theo ngày bán hàng. */
async function moveOrder(orderId: string, at: Date) {
  const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  await prisma.order.update({
    where: { id: orderId },
    data: {
      completedAt: o.completedAt ? at : null,
      cancelledAt: o.cancelledAt ? at : null,
      provisionalAt: o.provisionalAt ? new Date(at.getTime() - 60_000) : null,
    },
  });
  await prisma.orderItem.updateMany({
    where: { orderId, cancelledAt: { not: null } },
    data: { cancelledAt: at },
  });
}

const texts = (doc: PrintDoc) =>
  doc.blocks.flatMap((b: PrintBlock) =>
    b.type === "text"
      ? [b.text]
      : b.type === "row"
        ? [`${b.left} | ${b.right}`]
        : b.type === "cols"
          ? [b.cols.map((c) => c.text).join(" | ")]
          : [],
  );

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa"]) await resetUser(u);
  ({ token: ownerToken, actor } = await asActor("minh", "chuquan123"));
  ({ token: cashierToken, actor: cashier } = await asActor("mai", "1111"));
  saved = await getSettings(actor.branchId);
  await updateSettings(actor, {
    "rounding.step": 0,
    "order.autoSendOnPayment": true,
    "receipt.autoPrint": false,
    "payment.openDrawerOnCash": false,
    "day.cutoff": "04:00",
  });
  const station = await prisma.station.findFirstOrThrow({
    where: { branchId: actor.branchId, name: "Bếp nóng" },
  });
  const cat = await createCategory(actor, { name: "BC món", stationId: station.id, active: true });
  const mk = async (name: string, price: number, extra: Record<string, unknown> = {}) =>
    (
      await saveProduct(actor, null, {
        name,
        categoryId: cat.id,
        price,
        unit: "phần",
        kind: "NORMAL",
        taxRate: "DEFAULT",
        active: true,
        ...extra,
      } as never)
    ).id;
  ids.beef = await mk("BC bò lúc lắc", 165000);
  ids.rice = await mk("BC cơm chiên", 95000);
  ids.beer = await mk("BC bia lon", 25000);
  const area = await saveArea(actor, null, { name: "BC khu", active: true });
  await bulkCreateTables(actor, { areaId: area.id, prefix: "BC", start: 1, count: 20, seats: 4 });
  tables = (
    await prisma.diningTable.findMany({ where: { areaId: area.id }, orderBy: { sortOrder: "asc" } })
  ).map((t) => t.id);
  const methods = await ensurePaymentMethods(actor.branchId);
  for (const m of methods) method[m.kind] = m.id;
  await updatePaymentMethod(actor, method.CARD, {
    name: "Thẻ",
    active: true,
    config: { terminals: ["POS Vietcombank"] },
  });
  await closeOpen();

  // Ca 1 do Mai mở: đơn A (giảm giá món, giảm giá đơn, hủy một món đã gửi bếp), đơn B mang về
  shifts.s1 = (await openShift(cashier, { openingCash: 1_000_000 })).shift.id;
  orders.a = await dineIn(
    [
      { productId: ids.beef, quantity: 2 },
      { productId: ids.rice },
      { productId: ids.beer, quantity: 6 },
    ],
    4,
  );
  await sendToKitchen(actor, orders.a, null);
  const beer = await prisma.orderItem.findFirstOrThrow({
    where: { orderId: orders.a, productId: ids.beer },
  });
  await cancelItem(actor, orders.a, null, beer.id, { quantity: 2, reason: "Khách đổi ý" }, null);
  const rice = await prisma.orderItem.findFirstOrThrow({
    where: { orderId: orders.a, productId: ids.rice },
  });
  await setItemDiscount(
    actor,
    orders.a,
    null,
    rice.id,
    { type: "PERCENT", value: 1000, reason: "Khách quen" },
    null,
  );
  await setOrderDiscount(
    actor,
    orders.a,
    null,
    { type: "AMOUNT", value: 20000, reason: "Sinh nhật" },
    null,
  );
  await pay(orders.a, "CASH", 300000, { received: 300000 }, cashier);
  await pay(orders.a, "BANK", (await total(orders.a)) - 300000, {}, cashier);

  const tw = await openOrder(actor, { type: "TAKEAWAY", guestCount: 1 });
  orders.b = tw.id;
  await addItems(actor, orders.b, null, [{ productId: ids.rice, quantity: 2 }]);
  await pay(orders.b, "CARD", 190000, {
    terminal: "POS Vietcombank",
    cardType: "Visa",
    approvalCode: "123456",
  });
  await createCashTransaction(cashier, { kind: "OUT", category: "Mua đá", amount: 50000 });

  // Đơn E bị hủy cả đơn sau khi gửi bếp
  orders.e = await dineIn([{ productId: ids.beef }]);
  await sendToKitchen(actor, orders.e, null);
  await cancelOrder(actor, orders.e, null, "Khách bỏ về", null);
  await closeOpen(cashier);

  // Ca 2 do chủ quán mở: đơn C trả sau giờ cắt ngày
  shifts.s2 = (await openShift(actor, { openingCash: 500_000 })).shift.id;
  orders.c = await dineIn([{ productId: ids.beer, quantity: 4 }]);
  await pay(orders.c, "CASH", 100000, { received: 100000 });
  await closeOpen();

  // A trả lúc 21:30 ngày 20/11; B trả lúc 01:00 sáng 21/11 (vẫn thuộc ngày 20/11);
  // C trả lúc 04:30 sáng 21/11 (sau giờ cắt 04:00, thuộc ngày 21/11)
  await moveOrder(orders.a, vn(D1, "21:30"));
  await moveOrder(orders.b, vn(D2, "01:00"));
  await moveOrder(orders.e, vn(D1, "22:00"));
  await moveOrder(orders.c, vn(D2, "04:30"));
  await prisma.cashTransaction.updateMany({
    where: { shiftId: shifts.s1 },
    data: { businessDay: D1 },
  });
  // Ca 1 từ 17:00 ngày 20/11 tới 02:00 sáng 21/11; ca 2 từ 04:10 tới 05:00 sáng 21/11
  await prisma.shift.update({
    where: { id: shifts.s1 },
    data: { businessDay: D1, openedAt: vn(D1, "17:00"), closedAt: vn(D2, "02:00") },
  });
  await prisma.shift.update({
    where: { id: shifts.s2 },
    data: { businessDay: D2, openedAt: vn(D2, "04:10"), closedAt: vn(D2, "05:00") },
  });
});

afterAll(async () => {
  await closeOpen();
  await updateSettings(actor, {
    "rounding.step": saved["rounding.step"],
    "order.autoSendOnPayment": saved["order.autoSendOnPayment"],
    "receipt.autoPrint": saved["receipt.autoPrint"],
    "payment.openDrawerOnCash": saved["payment.openDrawerOnCash"],
    "day.cutoff": saved["day.cutoff"],
  });
  await prisma.outboxJob.deleteMany({ where: { type: "print", status: "PENDING" } });
});

describe("T1B.15 báo cáo cuối ngày", () => {
  it("khớp tổng các hóa đơn; đơn trả lúc 01:00 thuộc ngày bán hàng hôm trước", async () => {
    const r = await dayReport(actor.branchId, D1);
    const a = await prisma.order.findUniqueOrThrow({ where: { id: orders.a } });
    const b = await prisma.order.findUniqueOrThrow({ where: { id: orders.b } });
    expect(r.receipts).toBe(2);
    expect(r.revenue).toBe(a.total + b.total);
    expect(r.guests).toBe(a.guestCount + b.guestCount);
    // Theo hình thức lấy khoản thu của chính các hóa đơn: tổng bằng doanh thu
    expect(r.byMethod.reduce((s, m) => s + m.amount, 0)).toBe(r.revenue);
    expect(r.byMethod.map((m) => m.kind)).toEqual(["CASH", "BANK", "CARD"]);
    expect(r.byType.reduce((s, t) => s + t.amount, 0)).toBe(r.revenue);
    // Các bước tính tiền cộng lại đúng doanh thu
    expect(r.gross - r.itemDiscount - r.orderDiscount + r.surcharge + r.taxAdded + r.rounding).toBe(
      r.revenue,
    );
    expect(r.itemDiscount).toBe(9500);
    expect(r.orderDiscount).toBe(20000);
    expect(r.discountCount).toBe(2);
    // Hàng hóa: thành tiền cộng lại bằng tiền hàng; bia hủy 2 trong 6
    expect(r.items.reduce((s, i) => s + i.amount, 0)).toBe(a.itemsTotal + b.itemsTotal);
    const beer = r.items.find((i) => i.name === "BC bia lon")!;
    expect(beer).toMatchObject({ qty: 4000, amount: 100000, cancelledQty: 2000 });
    expect(r.items.find((i) => i.name === "BC cơm chiên")).toMatchObject({ qty: 3000 });
    // Hủy món: món đã gửi bếp, kể cả khi hủy cả đơn; giá trị = đơn giá × số lượng hủy
    expect(r.cancels.count).toBe(2);
    expect(r.cancels.amount).toBe(50000 + 165000);
    expect(r.cancels.byReason.map((x) => x.reason).sort()).toEqual(["Khách bỏ về", "Khách đổi ý"]);
    expect(r.cancelledOrders).toHaveLength(1);
    expect(r.cancelledOrders[0]).toMatchObject({ reason: "Khách bỏ về" });
    // Thu chi và các ca của ngày
    expect(r.vouchers).toMatchObject({ in: 0, out: 50000 });
    expect(r.shifts.map((s) => s.id)).toEqual([shifts.s1]);
    expect(r.shifts[0]).toMatchObject({ openedBy: "Mai", closedBy: "Mai", difference: 0 });
    expect(r.title).toBe("Ngày bán hàng 20/11/2026 · Thứ Sáu");
    expect(r.open).toBeNull();

    // Đơn C trả 04:30 sáng 21/11, sau giờ cắt: thuộc ngày 21/11
    const r2 = await dayReport(actor.branchId, D2);
    expect(r2.receipts).toBe(1);
    expect(r2.revenue).toBe(await total(orders.c));
    expect(r2.shifts.map((s) => s.id)).toEqual([shifts.s2]);
  });

  it("đổi giờ cắt ngày thì đơn 04:30 về ngày hôm trước", async () => {
    await updateSettings(actor, { "day.cutoff": "05:00" });
    try {
      expect((await dayReport(actor.branchId, D1)).receipts).toBe(3);
      expect((await dayReport(actor.branchId, D2)).receipts).toBe(0);
    } finally {
      await updateSettings(actor, { "day.cutoff": "04:00" });
    }
  });

  it("in khổ giấy cuộn, xuất Excel; thu ngân không xem được báo cáo cả ngày", async () => {
    const res = await dayRoute.POST(
      request("/api/reports/day", { token: ownerToken, body: { day: D1 } }),
      noParams,
    );
    expect(res.status).toBe(200);
    const job = await prisma.outboxJob.findFirst({
      where: { dedupeKey: { startsWith: "print:report:" } },
      orderBy: { createdAt: "desc" },
    });
    const lines = texts((job!.payload as unknown as { doc: PrintDoc }).doc);
    expect(lines).toContain("BÁO CÁO CUỐI NGÀY");
    const r = await dayReport(actor.branchId, D1);
    expect(lines).toContain(`Doanh thu | ${r.revenue.toLocaleString("vi-VN")}`);
    expect(lines.some((l) => l.startsWith("BC bia lon | 4 |"))).toBe(true);
    expect(lines.some((l) => l.startsWith("  Khách đổi ý (1)"))).toBe(true);

    const x = await dayRoute.GET(
      request(`/api/reports/day?day=${D1}&export=xlsx`, { token: ownerToken }),
      noParams,
    );
    expect(x.headers.get("content-type")).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await x.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Tổng hợp",
      "Hàng hóa",
      "Theo ca",
      "Thu chi",
      "Hủy món",
    ]);
    const sum = wb.getWorksheet("Tổng hợp")!;
    const revenueRow = sum
      .getSheetValues()
      .find((row) => Array.isArray(row) && row[1] === "Doanh thu") as unknown[];
    expect(revenueRow[2]).toBe(r.revenue);

    const denied = await dayRoute.GET(
      request(`/api/reports/day?day=${D1}`, { token: cashierToken }),
      noParams,
    );
    expect(denied.status).toBe(403);
    const dash = await dashboardRoute.GET(
      request(`/api/reports/dashboard`, { token: cashierToken }),
      noParams,
    );
    expect(dash.status).toBe(403);
  });
});

describe("1B.5.2 báo cáo ca", () => {
  it("số liệu ca và tiền két đúng, thu ngân không vào báo cáo quản lý kể cả ca mình", async () => {
    const r = await shiftReport(actor.branchId, shifts.s1);
    expect(r.kind).toBe("shift");
    expect(r.receipts).toBe(2);
    expect(r.cash).toMatchObject({ openingCash: 1_000_000, cashSales: 300000, cashOut: 50000 });
    expect(r.cash!.expectedCash).toBe(1_000_000 + 300000 - 50000);
    expect(r.cash!.difference).toBe(0);
    expect(r.cancels.count).toBe(2); // hủy món trong giờ ca

    const mine = await shiftReportRoute.GET(
      request(`/api/reports/shift/${shifts.s1}`, { token: cashierToken }),
      params({ id: shifts.s1 }),
    );
    expect(mine.status).toBe(403);
    const other = await shiftReportRoute.GET(
      request(`/api/reports/shift/${shifts.s2}`, { token: cashierToken }),
      params({ id: shifts.s2 }),
    );
    expect(other.status).toBe(403);
  });
});

describe("1B.5.1 danh sách hóa đơn", () => {
  it("lọc theo ngày, hình thức, bàn, ca; gồm đơn hủy; doanh thu chỉ tính hóa đơn", async () => {
    const all = await listInvoices(actor.branchId, { from: D1, to: D1 });
    expect(all.rows.map((r) => r.id).sort()).toEqual([orders.a, orders.b, orders.e].sort());
    expect(all.summary).toMatchObject({ receipts: 2, cancelled: 1 });
    expect(all.summary.revenue).toBe((await dayReport(actor.branchId, D1)).revenue);
    const b = all.rows.find((r) => r.id === orders.b)!;
    expect(b).toMatchObject({ businessDay: D1, status: "COMPLETED" });
    expect(b.label).toMatch(/^Mang về #\d+$/);
    expect(b.methods[0]).toMatch(/Thẻ/);
    expect(all.rows.find((r) => r.id === orders.e)).toMatchObject({
      status: "CANCELLED",
      note: "Khách bỏ về",
    });
    const a = all.rows.find((r) => r.id === orders.a)!;
    expect(a.methods).toEqual(["Tiền mặt", "Chuyển khoản"]);
    expect(a.discount).toBe(29500);
    expect(a.shift).toMatch(/^Ca \d+ · 20\/11$/);

    expect(
      (await listInvoices(actor.branchId, { from: D1, method: "CARD" })).rows.map((r) => r.id),
    ).toEqual([orders.b]);
    const tableA = (await prisma.orderTable.findFirstOrThrow({ where: { orderId: orders.a } }))
      .tableId;
    expect(
      (await listInvoices(actor.branchId, { from: D1, tableId: tableA })).rows.map((r) => r.id),
    ).toEqual([orders.a]);
    expect(
      (await listInvoices(actor.branchId, { from: D1, to: D2, shiftId: shifts.s2 })).rows.map(
        (r) => r.id,
      ),
    ).toEqual([orders.c]);
    expect(
      (await listInvoices(actor.branchId, { from: D1, status: "CANCELLED" })).rows.map((r) => r.id),
    ).toEqual([orders.e]);
    const code = (await prisma.order.findUniqueOrThrow({ where: { id: orders.a } })).code;
    expect(
      (await listInvoices(actor.branchId, { from: D1, q: code })).rows.map((r) => r.id),
    ).toEqual([orders.a]);
  });

  it("kỳ có hơn 5.000 hóa đơn vẫn đếm đủ, cộng đủ, lật trang không sót không trùng", async () => {
    const day = "2025-03-10";
    const count = 5205;
    const open = vn(day, "09:00").getTime();
    await prisma.order.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        branchId: actor.branchId,
        code: `NHIEU-${String(i).padStart(5, "0")}`,
        type: "TAKEAWAY" as const,
        status: "COMPLETED" as const,
        paymentStatus: "PAID" as const,
        businessDay: day,
        // Nhiều đơn đóng cùng một giây
        completedAt: new Date(open + Math.floor(i / 3) * 1000),
        total: 1000,
      })),
    });
    try {
      const at = (offset: number, limit = 200) =>
        listInvoices(actor.branchId, { from: day, to: day, offset, limit });
      const first = await at(0);
      expect(first.total).toBe(count);
      expect(first.summary).toMatchObject({ receipts: count, revenue: count * 1000 });
      expect(first.rows).toHaveLength(200);
      expect(first.rows[0].code).toMatch(/^NHIEU-0520[234]$/); // mới nhất trước
      const last = await at(5200);
      expect(last.rows).toHaveLength(5);
      expect(last.rows.at(-1)!.code).toMatch(/^NHIEU-0000[012]$/);
      const seen = new Set([...first.rows, ...(await at(200)).rows].map((r) => r.id));
      expect(seen.size).toBe(400);
      const all = await listInvoices(actor.branchId, { from: day, to: day }, { all: true });
      expect(new Set(all.rows.map((r) => r.id)).size).toBe(count);
    } finally {
      await prisma.order.deleteMany({ where: { code: { startsWith: "NHIEU-" } } });
    }
  });

  it("thu ngân không xem sổ hóa đơn quản lý, chủ quán xem chi tiết và xuất Excel", async () => {
    const res = await invoicesRoute.GET(
      request(`/api/invoices?from=${D1}&to=${D2}`, { token: cashierToken }),
      noParams,
    );
    expect(res.status).toBe(403);

    const own = await invoiceRoute.GET(
      request(`/api/invoices/${orders.a}`, { token: cashierToken }),
      params({ id: orders.a }),
    );
    expect(own.status).toBe(403);
    const notOwn = await invoiceRoute.GET(
      request(`/api/invoices/${orders.c}`, { token: cashierToken }),
      params({ id: orders.c }),
    );
    expect(notOwn.status).toBe(403);

    const d = await getInvoice(actor.branchId, orders.e);
    expect(d.cancel).toMatchObject({ reason: "Khách bỏ về", by: "Minh" });
    const da = await getInvoice(actor.branchId, orders.a);
    expect(da.savedTotal).toBe(da.order.totals.total);
    expect(da.order.payments).toHaveLength(2);

    const x = await invoicesRoute.GET(
      request(`/api/invoices?from=${D1}&to=${D2}&export=xlsx`, { token: ownerToken }),
      noParams,
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await x.arrayBuffer());
    expect(wb.getWorksheet("Hóa đơn")!.rowCount).toBe(1 + 4);
  });
});

describe("1B.5.4 trang Tổng quan", () => {
  it("doanh thu hôm nay khớp hóa đơn hôm nay; bàn đang dùng; 14 ngày", async () => {
    await openShift(actor, { openingCash: 200_000 });
    const sitting = await dineIn([{ productId: ids.rice }], 3);
    const paid = await dineIn([{ productId: ids.beer, quantity: 2 }]);
    await pay(paid, "CASH", 50000, { received: 50000 });
    const d = await dashboard(actor.branchId, "today");
    const day = d.days.from;
    const today = await prisma.order.findMany({
      where: { branchId: actor.branchId, status: "COMPLETED" },
      select: { completedAt: true, total: true },
    });
    const todayRevenue = (await dayReport(actor.branchId, day)).revenue;
    expect(d.report.revenue).toBe(todayRevenue);
    expect(today.length).toBeGreaterThan(0);
    expect(d.daily).toHaveLength(14);
    expect(d.daily.at(-1)).toMatchObject({ day, partial: true, revenue: todayRevenue });
    expect(d.tables.busy).toBeGreaterThanOrEqual(1);
    expect(d.seated).toBeGreaterThanOrEqual(3);
    expect(d.report.open!.orders).toBeGreaterThanOrEqual(1);
    expect(d.expectedCash!.amount).toBe(200_000 + 50000);
    expect(d.compare).not.toBeNull();
    await cancelOrder(actor, sitting, null, "Dọn bài kiểm thử", null);

    const res = await dashboardRoute.GET(
      request(`/api/reports/dashboard?range=7d`, { token: ownerToken }),
      noParams,
    );
    const body = (await res.json()) as { range: string; days: { from: string; to: string } };
    expect(body.range).toBe("7d");
    expect(body.days.to).toBe(day);
  });
});
