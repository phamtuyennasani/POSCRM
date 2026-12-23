import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { bulkCreateTables, saveArea } from "@/modules/tables/tables";
import {
  addItems,
  cancelItem,
  cancelOrder,
  openOrder,
  returnItem,
  sendToKitchen,
} from "@/modules/orders/orders";
import { mergeOrders, moveTable, splitOrder } from "@/modules/orders/table-ops";
import { setItemDiscount, setItemPrice, setOrderDiscount } from "@/modules/orders/discounts";
import { collectPayment, printProvisional } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { saveChannel, deleteChannel } from "@/modules/price-lists/channels";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { closeShift, computeSummary, openDrawerForCount } from "@/modules/shifts/shifts";
import { createRefund } from "@/modules/refunds/refunds";
import { reconReport } from "@/modules/app-orders/receivables";
import { dayReport, rangeReport } from "@/modules/reports/sales";
import { salesAnalysis } from "@/modules/reports/analysis";
import { lossReport } from "@/modules/reports/losses";
import { anomalyReport } from "@/modules/reports/anomalies";
import * as salesRoute from "@/app/api/reports/sales/route";
import * as lossesRoute from "@/app/api/reports/losses/route";
import * as anomaliesRoute from "@/app/api/reports/anomalies/route";
import * as todayRoute from "@/app/api/reports/anomalies/today/route";
import * as drawerRoute from "@/app/api/drawer/route";
import { ensureOpenShift, ensureSeed, loginAs, noParams, request, resetUser } from "./helpers";

// 2.10 báo cáo vận hành (KE-HOACH 5.8): T2.12, T2.22. Số liệu dựng ở các ngày riêng của tháng 9/2026
// rồi dời thời gian, để không lẫn với đơn các bài khác thu "hôm nay".

type Actor = ReturnType<typeof actorOf>;
let minh: Actor;
let mai: Actor;
let hoa: Actor;
let ownerToken = "";
let cashierToken = "";
let branchId = "";
let saved: Awaited<ReturnType<typeof getSettings>>;
let tables: string[] = [];
let used = 0;
const ids: Record<string, string> = {};
const method: Record<string, string> = {};

const SALES = "2026-09-07"; // thứ Hai
const SALES2 = "2026-09-08";
const ODD = "2026-09-14"; // các dấu hiệu bất thường
const RATE = "2026-09-21"; // so tỷ lệ giữa hai thu ngân
const vn = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+07:00`);

async function asActor(username: string, secret: string) {
  const token = await loginAs(username, secret);
  const s = (await findSession(token))!;
  return { token, actor: actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null }) };
}

type Line = { productId: string; quantity?: number };

async function dineIn(lines: Line[], opts: { by?: Actor; staffId?: string; guests?: number } = {}) {
  const by = opts.by ?? minh;
  const o = await openOrder(by, {
    type: "DINE_IN",
    tableIds: [tables[used++]],
    guestCount: opts.guests ?? 2,
    staffId: opts.staffId ?? null,
  });
  await addItems(by, o.id, null, lines);
  return o.id;
}

const row = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
const itemOf = async (orderId: string, productId: string) =>
  (
    await prisma.orderItem.findFirstOrThrow({
      where: { orderId, productId, status: { not: "CANCELLED" } },
    })
  ).id;

async function pay(orderId: string, kind = "CASH", by: Actor = minh) {
  const o = await row(orderId);
  await collectPayment(by, orderId, null, {
    methodId: method[kind],
    amount: o.total - o.paidTotal,
    buyer: null,
    print: false,
    openDrawer: false,
  });
  return (await row(orderId)).total;
}

const bill = (orderId: string, by: Actor = minh) => printProvisional(by, orderId, null);

/**
 * Dời đơn sang ngày khác: đóng (hoặc đang mở) lúc `at`, mở trước đó `open` phút. Mọi mốc giữa chừng
 * dời cùng một khoảng nên thứ tự in tạm tính, hủy món, thu tiền giữ nguyên.
 */
async function shiftTo(orderId: string, at: Date, open = 60) {
  const o = await row(orderId);
  const anchor = o.completedAt ?? o.cancelledAt ?? new Date();
  const move = (d: Date | null) =>
    d ? new Date(d.getTime() + (at.getTime() - anchor.getTime())) : null;
  await prisma.order.update({
    where: { id: orderId },
    data: {
      openedAt: new Date(at.getTime() - open * 60_000),
      completedAt: move(o.completedAt),
      cancelledAt: move(o.cancelledAt),
      provisionalAt: move(o.provisionalAt),
      firstProvisionalAt: move(o.firstProvisionalAt),
    },
  });
  for (const i of await prisma.orderItem.findMany({
    where: { orderId, cancelledAt: { not: null } },
  }))
    await prisma.orderItem.update({
      where: { id: i.id },
      data: { cancelledAt: move(i.cancelledAt) },
    });
  for (const r of await prisma.itemReturn.findMany({ where: { orderId } }))
    await prisma.itemReturn.update({
      where: { id: r.id },
      data: { createdAt: move(r.createdAt)! },
    });
  for (const t of await prisma.orderTable.findMany({ where: { orderId } }))
    await prisma.orderTable.update({
      where: { id: t.id },
      data: { releasedAt: move(t.releasedAt) },
    });
  for (const l of await prisma.auditLog.findMany({
    where: { entityType: "order", entityId: orderId },
  }))
    await prisma.auditLog.update({ where: { id: l.id }, data: { createdAt: move(l.createdAt)! } });
}

const day = (d: string) => ({ from: d, to: d });
const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa", "tuan"]) await resetUser(u);
  ({ token: ownerToken, actor: minh } = await asActor("minh", "chuquan123"));
  ({ token: cashierToken, actor: mai } = await asActor("mai", "1111"));
  ({ actor: hoa } = await asActor("hoa", "2222"));
  branchId = minh.branchId;
  ids.tuan = (await prisma.user.findUniqueOrThrow({ where: { username: "tuan" } })).id;
  saved = await getSettings(branchId);
  await updateSettings(minh, {
    "rounding.step": 0,
    "order.autoSendOnPayment": true,
    "order.autoSendOnProvisional": true,
    "receipt.autoPrint": false,
    "payment.openDrawerOnCash": false,
    "day.cutoff": "04:00",
    "anomaly.provisionalPrints": 2,
    "anomaly.openMinutes": 180,
    "anomaly.rateTimes": 2,
  });
  await ensureOpenShift(minh);
  for (const m of await ensurePaymentMethods(branchId)) method[m.kind] = m.id;
  const station = await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } });
  const food = await createCategory(minh, { name: "VH món", stationId: station.id, active: true });
  const drink = await createCategory(minh, {
    name: "VH nước",
    stationId: station.id,
    active: true,
  });
  const mk = async (name: string, price: number, categoryId: string) =>
    (await saveProduct(minh, null, { name, categoryId, price, kind: "NORMAL" } as never)).id;
  ids.beef = await mk("VH bò", 200_000, food.id);
  ids.rice = await mk("VH cơm", 100_000, food.id);
  ids.beer = await mk("VH bia", 20_000, drink.id);
  await prisma.product.update({ where: { id: ids.beer }, data: { kitchenHidden: true } });
  ids.area = (await saveArea(minh, null, { name: "VH khu", active: true })).id;
  await bulkCreateTables(minh, { areaId: ids.area, prefix: "VH", start: 1, count: 40, seats: 4 });
  tables = (
    await prisma.diningTable.findMany({
      where: { areaId: ids.area },
      orderBy: { sortOrder: "asc" },
    })
  ).map((t) => t.id);
  ids.grab = (
    await saveChannel(minh, null, { name: "VH Grab", commissionBp: 2000, feePerOrder: 1000 })
  ).id;
});

afterAll(async () => {
  await updateSettings(minh, {
    "rounding.step": saved["rounding.step"],
    "order.autoSendOnPayment": saved["order.autoSendOnPayment"],
    "order.autoSendOnProvisional": saved["order.autoSendOnProvisional"],
    "receipt.autoPrint": saved["receipt.autoPrint"],
    "payment.openDrawerOnCash": saved["payment.openDrawerOnCash"],
    "day.cutoff": saved["day.cutoff"],
    "anomaly.provisionalPrints": saved["anomaly.provisionalPrints"],
    "anomaly.openMinutes": saved["anomaly.openMinutes"],
    "anomaly.rateTimes": saved["anomaly.rateTimes"],
  });
  // Bỏ khoản phải nhận của đơn thử để xóa được kênh, bài đối soát app không thấy số liệu lạ
  await prisma.appReceivable.deleteMany({ where: { channelId: ids.grab } });
  await deleteChannel(minh, ids.grab);
});

describe("T2.22 bán hàng theo kỳ, tiền còn lại theo kênh", () => {
  let a = 0;
  let b = 0;
  let c = 0;
  let app = 0;
  let refunded = 0;

  beforeAll(async () => {
    // A: hai bàn, Tuấn phụ trách, Mai thu; giảm giá món và giảm giá cả đơn
    const oa = await dineIn([{ productId: ids.beef }, { productId: ids.beer, quantity: 4 }], {
      staffId: ids.tuan,
      guests: 4,
    });
    await moveTable(minh, oa, null, { toTableId: tables[used++], mode: "attach" });
    await setItemDiscount(
      mai,
      oa,
      null,
      await itemOf(oa, ids.beef),
      { type: "PERCENT", value: 1000, reason: "Khách quen" },
      { id: hoa.userId!, name: hoa.userName! },
    );
    await setOrderDiscount(
      minh,
      oa,
      null,
      { type: "AMOUNT", value: 10_000, reason: "Sinh nhật" },
      null,
    );
    a = await pay(oa, "CASH", mai);
    await shiftTo(oa, vn(SALES, "18:30"), 90);
    ids.a = oa;
    // B: chuyển bàn rồi thu; thu lúc 01:00 sáng hôm sau vẫn thuộc ngày 07/09
    const ob = await dineIn([{ productId: ids.rice, quantity: 2 }]);
    ids.tableB = tables[used++];
    await moveTable(minh, ob, null, { toTableId: ids.tableB, mode: "move" });
    await setItemPrice(
      mai,
      ob,
      null,
      await itemOf(ob, ids.rice),
      { unitPrice: 80_000, reason: "Món ra chậm" },
      { id: hoa.userId!, name: hoa.userName! },
    );
    b = await pay(ob, "BANK");
    await shiftTo(ob, vn(SALES2, "01:00"), 30);
    // C: mang về ngày 08/09, sau đó hoàn một món
    const oc = await openOrder(minh, { type: "TAKEAWAY" });
    await addItems(minh, oc.id, null, [{ productId: ids.rice }, { productId: ids.beer }]);
    c = await pay(oc.id);
    await shiftTo(oc.id, vn(SALES2, "11:15"), 20);
    const r = await createRefund(minh, null, {
      orderId: oc.id,
      lines: [{ id: await itemOf(oc.id, ids.beer), quantity: 1 }],
      methodId: method.CASH,
      reason: "Bia hết hạn",
      print: false,
    });
    refunded = r.amount;
    await prisma.refund.update({ where: { id: r.id }, data: { businessDay: SALES2 } });
    // Đơn app, thu bằng app đối soát
    const od = await openOrder(minh, {
      type: "DELIVERY",
      channelId: ids.grab,
      appOrderCode: `VH-${Date.now()}`,
    });
    await addItems(minh, od.id, null, [{ productId: ids.beef }]);
    app = await pay(od.id, "APP");
    await shiftTo(od.id, vn(SALES2, "11:40"), 10);
    await prisma.appReceivable.updateMany({
      where: { orderId: od.id },
      data: { businessDay: SALES2 },
    });
  });

  it("tổng của mọi cách xem bằng doanh thu kỳ, khớp báo cáo cuối ngày", async () => {
    const r = await salesAnalysis(branchId, { from: SALES, to: SALES2 });
    const revenue = a + b + c + app;
    expect(r.total).toMatchObject({ receipts: 4, revenue, refunds: refunded });
    expect((await rangeReport(branchId, SALES, SALES2)).revenue).toBe(revenue);
    for (const rows of [r.byDay, r.byHour, r.byWeekday, r.byMonth, r.staff, r.tables, r.channels])
      expect(sum(rows as { revenue: number }[], (x) => x.revenue)).toBe(revenue);
    expect(sum(r.staff, (x) => x.collected)).toBe(revenue);
    expect(sum(r.items, (x) => x.amount)).toBe(r.total.itemsAmount);

    // Đơn thu 01:00 sáng 08/09 thuộc ngày bán hàng 07/09, nhưng là giờ 1
    expect(r.byDay.map((x) => [x.key, x.revenue, x.refunds])).toEqual([
      [SALES, a + b, 0],
      [SALES2, c + app, refunded],
    ]);
    expect((await dayReport(branchId, SALES)).revenue).toBe(a + b);
    const hour = (h: string) => r.byHour.find((x) => x.key === h)!.revenue;
    expect([hour("18"), hour("1"), hour("11"), hour("12")]).toEqual([a, b, c + app, 0]);
    expect(r.byHour[0].key).toBe("4"); // bắt đầu từ giờ cắt ngày
    expect(r.byWeekday.find((x) => x.key === "1")).toMatchObject({ revenue: a + b, days: 1 });
    expect(r.byMonth).toMatchObject([{ key: "2026-09", days: 2, revenue }]);
  });

  it("nhân viên phụ trách và người thu tách riêng; đơn nhiều bàn tính bàn chính; chuyển bàn tính bàn cuối", async () => {
    const r = await salesAnalysis(branchId, day(SALES));
    const person = (name: string) => r.staff.find((x) => x.name === name);
    expect(person("Tuấn")).toMatchObject({ receipts: 1, guests: 4, revenue: a, collected: 0 });
    expect(person("Mai")).toMatchObject({ receipts: 0, revenue: 0, collected: a });
    expect(person("Minh")).toMatchObject({ receipts: 1, revenue: b, collected: b });
    const names = await prisma.diningTable.findMany({
      where: { id: { in: [tables[0], ids.tableB] } },
      orderBy: { sortOrder: "asc" },
    });
    expect(r.tables.map((t) => [t.area, t.table, t.revenue, t.minutes])).toEqual(
      [
        ["VH khu", names[0].name, a, 90],
        ["VH khu", names[1].name, b, 30],
      ].sort((x, y) => (y[2] as number) - (x[2] as number)),
    );
    const beef = r.items.find((x) => x.name === "VH bò")!;
    expect(beef).toMatchObject({ group: "VH món", qty: 1000, discount: 20_000, amount: 180_000 });
  });

  it("còn lại theo kênh = doanh thu − hoàn − chiết khấu − phí, khớp trang Đối soát app", async () => {
    const r = await salesAnalysis(branchId, day(SALES2));
    const grab = r.channels.find((x) => x.label === "VH Grab")!;
    const recon = (await reconReport(branchId, day(SALES2))).channels.find(
      (x) => x.channelId === ids.grab,
    )!;
    expect(grab).toMatchObject({ app: true, revenue: app, commission: 40_000, fee: 1000 });
    expect(grab.remain).toBe(recon.net);
    const away = r.channels.find((x) => x.key === "TAKEAWAY")!;
    expect(away).toMatchObject({ revenue: c, refunds: refunded, remain: c - refunded });
    expect(r.total.remain).toBe(c + app - refunded - 41_000);
    expect(r.tables.map((t) => t.area).sort()).toEqual(["Mang về", "Đơn app"].sort());
  });

  it("hủy, giảm, hoàn: theo lý do, theo người làm kèm người duyệt; sửa giá liệt kê riêng", async () => {
    const r = await lossReport(branchId, { from: SALES, to: SALES2 });
    const days = [await dayReport(branchId, SALES), await dayReport(branchId, SALES2)];
    expect(r.discounts).toMatchObject({ count: 2, amount: 30_000, items: 20_000, orders: 10_000 });
    expect(r.discounts.amount).toBe(sum(days, (d) => d.itemDiscount + d.orderDiscount));
    expect(r.discounts.byUser).toMatchObject([
      { name: "Mai", count: 1, amount: 20_000 },
      { name: "Minh", count: 1, amount: 10_000 },
    ]);
    expect(r.discounts.byReason.map((x) => x.name)).toEqual(["Khách quen", "Sinh nhật"]);
    expect(r.discounts.lines.find((l) => l.by === "Mai")).toMatchObject({
      approvedBy: "Hòa",
      what: "1 VH bò · 10%",
    });
    expect(r.prices).toMatchObject({ count: 1, amount: 40_000 });
    expect(r.prices.lines[0]).toMatchObject({
      by: "Mai",
      approvedBy: "Hòa",
      reason: "Món ra chậm",
    });
    expect(r.refunds).toMatchObject({ count: 1, amount: refunded });
    expect(r.refunds.byMethod).toMatchObject([{ amount: refunded }]);
    expect(r.cancels.count).toBe(0);
    expect(r.revenue).toBe(a + b + c + app);
  });
});

describe("T2.12 dấu hiệu bất thường", () => {
  const at = (hhmm: string) => vn(ODD, hhmm);

  it("bắt đủ: hủy sau tạm tính, in nhiều lần, mở quá lâu, mở két; đơn bình thường không bị liệt kê", async () => {
    // Hủy một món sau khi in, in lại, thu ít hơn: vừa "hủy sau tạm tính" vừa "in nhiều lần" màu đỏ
    const bad = await dineIn([{ productId: ids.beef }, { productId: ids.rice }], { by: mai });
    await bill(bad, mai);
    await cancelItem(
      mai,
      bad,
      null,
      await itemOf(bad, ids.beef),
      { quantity: 1, reason: "Khách đổi món" },
      { id: hoa.userId!, name: hoa.userName! },
    );
    await bill(bad, mai);
    await pay(bad, "CASH", mai);
    await shiftTo(bad, at("12:00"));
    // Gọi thêm rồi in lại, và khách trả bia lúc kiểm đồ rồi in lại: có liệt kê nhưng không đỏ
    const more = await dineIn([{ productId: ids.rice }]);
    await bill(more);
    await addItems(minh, more, null, [{ productId: ids.beer }]);
    await bill(more);
    await pay(more);
    await shiftTo(more, at("13:00"));
    const back = await dineIn([{ productId: ids.rice }, { productId: ids.beer, quantity: 6 }]);
    await bill(back);
    await returnItem(minh, back, null, await itemOf(back, ids.beer), 2, "Khách không mở");
    await bill(back);
    await pay(back);
    await shiftTo(back, at("14:00"));
    // Mở 5 tiếng mới thu
    const slow = await dineIn([{ productId: ids.rice }], { staffId: ids.tuan });
    await pay(slow);
    await shiftTo(slow, at("19:00"), 300);
    // Đã in rồi hủy cả đơn hai món: một dòng
    const gone = await dineIn([{ productId: ids.rice }, { productId: ids.beer }]);
    await bill(gone);
    await cancelOrder(minh, gone, null, "Khách bỏ về", null);
    await shiftTo(gone, at("20:00"));
    // Bình thường: hủy món trước khi in, in một lần, thu trong một tiếng
    const fine = await dineIn([{ productId: ids.beef }, { productId: ids.rice }]);
    await sendToKitchen(minh, fine, null);
    await cancelItem(
      minh,
      fine,
      null,
      await itemOf(fine, ids.beef),
      { quantity: 1, reason: "Hết món" },
      null,
    );
    await bill(fine);
    await pay(fine);
    await shiftTo(fine, at("21:00"));

    const r = await anomalyReport(branchId, day(ODD));
    const place = async (id: string) =>
      (
        await prisma.orderTable.findFirstOrThrow({
          where: { orderId: id },
          include: { table: true },
        })
      ).table.name;
    const of = (k: string) => r.events.filter((e) => e.kind === k);

    expect(r.counts).toEqual({ CANCEL_AFTER_BILL: 2, MANY_BILLS: 3, LONG_OPEN: 1, DRAWER: 0 });
    expect(r.totalEvents).toBe(6);
    expect(of("CANCEL_AFTER_BILL").map((e) => [e.place, e.by, e.approvedBy])).toEqual([
      [await place(gone), "Minh", null],
      [await place(bad), "Mai", "Hòa"],
    ]);
    expect(of("CANCEL_AFTER_BILL")[0].detail).toBe(
      "Hủy cả đơn, 2 món · 120.000đ · lý do: Khách bỏ về",
    );
    expect(of("CANCEL_AFTER_BILL")[1]).toMatchObject({
      severe: true,
      order: { id: bad, code: (await row(bad)).code },
    });
    expect(of("MANY_BILLS").map((e) => [e.place, e.severe])).toEqual([
      [await place(back), false],
      [await place(more), false],
      [await place(bad), true],
    ]);
    expect(of("MANY_BILLS")[2].detail).toBe("In 2 lần: 300.000 → 100.000đ");
    expect(of("MANY_BILLS")[0].detail).toContain("khách có trả lại món");
    expect(of("LONG_OPEN")[0]).toMatchObject({ place: await place(slow), by: "Tuấn" });
    const ok = await place(fine);
    expect(r.events.some((e) => e.place === ok)).toBe(false);

    // Báo cáo cuối ngày tính giống: hủy rồi in lại tạm tính vẫn là "sau tạm tính"
    expect((await dayReport(branchId, ODD)).cancels).toMatchObject({
      count: 4,
      afterProvisional: 3,
    });
    const losses = await lossReport(branchId, day(ODD));
    expect(losses.cancels).toMatchObject({ count: 4, afterProvisional: 3 });
    // Khách trả bia khi kiểm đồ: có trong báo cáo, không cộng vào tiền hủy món
    expect(losses.returns).toMatchObject({ count: 1, amount: 40_000 });
    expect(losses.returns.lines[0]).toMatchObject({
      what: "2 VH bia · nhập lại kho",
      reason: "Khách không mở",
      by: "Minh",
      approvedBy: null,
      flag: "sau tạm tính",
    });
  });

  it("đổi ngưỡng trong cài đặt thì danh sách đổi theo", async () => {
    await updateSettings(minh, { "anomaly.provisionalPrints": 3, "anomaly.openMinutes": 301 });
    const r = await anomalyReport(branchId, day(ODD));
    expect(r.counts).toMatchObject({ MANY_BILLS: 0, LONG_OPEN: 0, CANCEL_AFTER_BILL: 2 });
    expect(r.limits).toMatchObject({ prints: 3, openMinutes: 301 });
    await updateSettings(minh, { "anomaly.provisionalPrints": 2, "anomaly.openMinutes": 180 });
  });

  it("đơn tách ra, đơn nhận ghép giữ mốc in tạm tính của đơn gốc", async () => {
    const src = await dineIn([{ productId: ids.rice }, { productId: ids.beef }]);
    await bill(src);
    const split = await splitOrder(minh, src, null, {
      lines: [{ itemId: await itemOf(src, ids.beef), quantity: 1 }],
      target: { kind: "bill" },
    });
    const first = (await row(src)).firstProvisionalAt;
    expect(first).not.toBeNull();
    expect((await row(split.targetOrderId)).firstProvisionalAt).toEqual(first);
    const target = await dineIn([{ productId: ids.rice }]);
    expect((await row(target)).firstProvisionalAt).toBeNull();
    await mergeOrders(minh, target, null, { sourceOrderIds: [src, split.targetOrderId] });
    expect((await row(target)).firstProvisionalAt).toEqual(first);
    await cancelItem(
      minh,
      target,
      null,
      await itemOf(target, ids.beef),
      { quantity: 1, reason: "Khách đổi ý" },
      null,
    );
    const r = await anomalyReport(branchId, {});
    const name = (
      await prisma.orderTable.findFirstOrThrow({
        where: { orderId: target, releasedAt: null },
        include: { table: true },
        orderBy: { joinedAt: "asc" },
      })
    ).table.name;
    const hit = r.events.filter((e) => e.kind === "CANCEL_AFTER_BILL" && e.place.startsWith(name));
    expect(hit).toHaveLength(1);
    expect(hit[0].order).toBeNull(); // đơn còn mở, chưa có ở trang Hóa đơn
    await cancelOrder(minh, target, null, "Xong bài", null);
  });

  it("mở két: cần quyền hoặc PIN quản lý, phải có lý do; đếm tiền rồi kết ca thì không tính", async () => {
    const before = (await anomalyReport(branchId, {})).counts.DRAWER;
    const call = (token: string, body: unknown, approval?: unknown) =>
      drawerRoute.POST(
        request("/api/drawer", {
          token,
          body,
          headers: approval ? { "x-approval": JSON.stringify(approval) } : {},
        }),
        noParams,
      );
    expect((await call(ownerToken, { reason: " " })).status).toBe(400);
    const denied = await call(cashierToken, { reason: "Đổi tiền lẻ" });
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe("APPROVAL_REQUIRED");
    expect(
      (await call(cashierToken, { reason: "Đổi tiền lẻ" }, { userId: hoa.userId, pin: "2222" }))
        .status,
    ).toBe(200);

    // Mở để đếm tiền: vừa mở thì chưa tính, quá 30 phút chưa kết ca thì tính, kết ca kịp thì thôi
    const shiftId = await ensureOpenShift(minh);
    await openDrawerForCount(mai, shiftId);
    const list = async () =>
      (await anomalyReport(branchId, {})).events.filter((e) => e.kind === "DRAWER");
    expect(await list()).toHaveLength(before + 1);
    expect((await list())[0]).toMatchObject({ by: "Mai", approvedBy: "Hòa", severe: true });
    expect((await list())[0].detail).toContain("Đổi tiền lẻ");
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "cash.drawer_open", entityId: shiftId },
      orderBy: { createdAt: "desc" },
    });
    const late = new Date(Date.now() - 40 * 60_000);
    await prisma.auditLog.update({ where: { id: log.id }, data: { createdAt: late } });
    expect((await list()).some((e) => e.detail.includes("chưa kết ca"))).toBe(true);
    await prisma.auditLog.update({ where: { id: log.id }, data: { createdAt: new Date() } });
    const open = await prisma.shift.findUniqueOrThrow({ where: { id: shiftId } });
    const { expectedCash } = await computeSummary(prisma, branchId, open);
    await closeShift(minh, shiftId, { expectedCash, countedCash: expectedCash, print: false });
    expect(await list()).toHaveLength(before + 1);
    await ensureOpenShift(minh);
  });

  it("tỷ lệ hủy, giảm giá: người gấp 2 lần phần còn lại và từ 3 lần trở lên mới đánh dấu", async () => {
    const at2 = (hhmm: string) => vn(RATE, hhmm);
    // Minh bán 1.000.000, hủy 1 lần 20.000. Mai bán 600.000, hủy 3 lần 60.000, giảm giá 1 lần
    const m = await dineIn([
      { productId: ids.beef, quantity: 5 },
      { productId: ids.beer, quantity: 1 },
    ]);
    await sendToKitchen(minh, m, null);
    const cancelBeer = (by: Actor, id: string, itemId: string) =>
      cancelItem(by, id, null, itemId, { quantity: 1, reason: "Khách đổi ý" }, null);
    await cancelBeer(minh, m, await itemOf(m, ids.beer));
    await pay(m);
    await shiftTo(m, at2("12:00"));
    const k = await dineIn(
      [
        { productId: ids.beef, quantity: 3 },
        { productId: ids.beer, quantity: 3 },
      ],
      { by: mai, staffId: ids.tuan },
    );
    await sendToKitchen(mai, k, null);
    for (let i = 0; i < 3; i++) await cancelBeer(mai, k, await itemOf(k, ids.beer));
    await setItemDiscount(
      mai,
      k,
      null,
      await itemOf(k, ids.beef),
      { type: "AMOUNT", value: 60_000, reason: "Khách quen" },
      null,
    );
    await pay(k, "CASH", mai);
    await shiftTo(k, at2("13:00"));

    const { rates } = await anomalyReport(branchId, day(RATE));
    const by = (name: string) => rates.actor.find((x) => x.name === name)!;
    expect(by("Minh")).toMatchObject({ sold: 1_000_000, cancelCount: 1, cancelHigh: false });
    expect(by("Mai")).toMatchObject({
      sold: 600_000,
      entered: 660_000,
      cancelCount: 3,
      cancelAmount: 60_000,
      cancelHigh: true,
      discountCount: 1,
      discountAmount: 60_000,
      discountHigh: false, // mới một lần
    });
    expect(by("Mai").cancelTimes).toBeCloseTo(60 / 660 / (20 / 1020), 5);
    // Theo nhân viên phụ trách: đơn của Mai mở cho Tuấn
    expect(rates.staff.map((x) => [x.name, x.cancelAmount])).toEqual([
      ["Tuấn", 60_000],
      ["Minh", 20_000],
    ]);
  });
});

describe("API báo cáo vận hành", () => {
  const routes = [
    ["sales", salesRoute.GET, 8],
    ["losses", lossesRoute.GET, 9],
    ["anomalies", anomaliesRoute.GET, 3],
  ] as const;

  it("cần quyền xem cả quán; kỳ quá một năm bị chặn; nhập ngược ngày thì tự đổi lại", async () => {
    for (const [name, GET] of routes) {
      const get = (token: string, q: string) =>
        GET(request(`/api/reports/${name}${q}`, { token }), noParams);
      expect((await get(cashierToken, "")).status).toBe(403);
      expect((await get(ownerToken, "?from=2025-01-01&to=2026-09-01")).status).toBe(400);
      const r = await (await get(ownerToken, `?from=${SALES2}&to=${SALES}`)).json();
      expect(r).toMatchObject({ from: SALES, to: SALES2 });
    }
    const t = (token: string) =>
      todayRoute.GET(request("/api/reports/anomalies/today", { token }), noParams);
    expect((await t(cashierToken)).status).toBe(403);
    expect((await (await t(ownerToken)).json()).count).toBeGreaterThan(0);
  });

  it("xuất Excel đủ các trang tính và ghi nhật ký", async () => {
    for (const [name, GET, sheets] of routes) {
      const res = await GET(
        request(`/api/reports/${name}?from=${SALES}&to=${ODD}&export=xlsx`, { token: ownerToken }),
        noParams,
      );
      expect(res.headers.get("content-type")).toContain("spreadsheetml");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await res.arrayBuffer()) as never);
      expect(wb.worksheets).toHaveLength(sheets);
    }
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "data.export", entityType: "report" },
      orderBy: { createdAt: "desc" },
    });
    expect(log.entityLabel).toBe(`Dấu hiệu bất thường ${SALES} đến ${ODD}`);
  });
});
