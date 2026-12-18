import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { getCatalog } from "@/modules/menu/catalog";
import { bulkCreateTables, saveArea } from "@/modules/tables/tables";
import { addItems, cancelOrder, openOrder, sendToKitchen } from "@/modules/orders/orders";
import { changeOrderType, mergeOrders, moveTable, splitOrder } from "@/modules/orders/table-ops";
import { saveSurcharge, deleteSurcharge } from "@/modules/orders/surcharges";
import { setItemPrice, setOrderDiscount } from "@/modules/orders/discounts";
import { getFloor, getOrder } from "@/modules/orders/queries";
import { collectPayment, voidPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods, updatePaymentMethod } from "@/modules/payments/methods";
import { deleteChannel, listChannels, saveChannel } from "@/modules/price-lists/channels";
import { savePriceItems, savePriceList } from "@/modules/price-lists/price-lists";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { computeSummary } from "@/modules/shifts/shifts";
import { createRefund, refundBasis } from "@/modules/refunds/refunds";
import { shiftReport, today } from "@/modules/reports/sales";
import { listInvoices } from "@/modules/reports/invoices";
import { addDays } from "@/modules/reports/shared";
import { kitchenBoard } from "@/modules/kitchen/board";
import { updateAppOrder } from "@/modules/app-orders/update";
import {
  receivePayout,
  reconLines,
  reconReport,
  voidReceipt,
} from "@/modules/app-orders/receivables";
import * as reconRoute from "@/app/api/app-orders/route";
import * as receiptsRoute from "@/app/api/app-orders/receipts/route";
import { ensureOpenShift, ensureSeed, loginAs, noParams, request, resetUser } from "./helpers";

// 2.7 đơn từ app giao đồ ăn (KE-HOACH 5.4 "Quy tắc đơn từ app giao đồ ăn"): T2.10, T2.21.

let actor: ReturnType<typeof actorOf>;
let branchId = "";
let shiftId = "";
let saved: Awaited<ReturnType<typeof getSettings>>;
const ids: Record<string, string> = {};
const method: Record<string, string> = {};
let tables: string[] = [];
let n = 0;
const nextCode = () => `T-${Date.now().toString(36)}-${++n}`.toUpperCase();

const open = (channelId: string, appOrderCode = nextCode()) =>
  openOrder(actor, { type: "DELIVERY", channelId, appOrderCode });
const add = (orderId: string, ...productIds: string[]) =>
  addItems(
    actor,
    orderId,
    null,
    productIds.map((productId) => ({ productId })),
  );
const cancel = (id: string) => cancelOrder(actor, id, null, "Xong bài", null);
const row = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
const pay = (orderId: string, kind: string, amount: number) =>
  collectPayment(actor, orderId, null, {
    methodId: method[kind],
    amount,
    buyer: null,
    print: false,
    openDrawer: false,
  });
/** Đơn app gồm các món, thu đủ bằng "app đối soát". */
async function sell(channelId: string, productIds: string[]) {
  const o = await open(channelId);
  await add(o.id, ...productIds);
  const { total, appOrderCode } = await row(o.id);
  await pay(o.id, "APP", total);
  return { id: o.id, total, appOrderCode: appOrderCode! };
}
const channelRow = async (channelId: string, from?: string, to?: string) =>
  (await reconReport(branchId, { from, to })).channels.find((c) => c.channelId === channelId)!;
const refund = async (orderId: string, kind: string, lines: { id: string; quantity: number }[]) =>
  createRefund(actor, null, {
    orderId,
    lines,
    methodId: method[kind],
    reason: "Khách báo thiếu món",
    print: false,
  });
/** Dời mọi khoản phải nhận của một đơn về ngày trước, để dựng số liệu kỳ cũ. */
const backdate = (orderId: string, day: string) =>
  prisma.appReceivable.updateMany({ where: { orderId }, data: { businessDay: day } });

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa", "tuan", "long"]) await resetUser(u);
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  branchId = actor.branchId;
  saved = await getSettings(branchId);
  shiftId = await ensureOpenShift(actor);
  for (const m of await ensurePaymentMethods(branchId)) method[m.kind] = m.id;
  const station = await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } });
  ids.station = station.id;
  const cat = await createCategory(actor, { name: "APP món", stationId: station.id, active: true });
  const mk = async (name: string, price: number) =>
    (await saveProduct(actor, null, { name, categoryId: cat.id, price, kind: "NORMAL" } as never))
      .id;
  ids.beef = await mk("APP bò", 100_000);
  ids.rice = await mk("APP cơm", 45_500); // giá lẻ để thấy đơn app không làm tròn
  const grab = await saveChannel(actor, null, { name: "Grab thử", commissionBp: 2500 });
  const shopee = await saveChannel(actor, null, {
    name: "Shopee thử",
    commissionBp: 2200,
    feePerOrder: 2000,
  });
  ids.grab = grab.id;
  ids.shopee = shopee.id;
  const list = await savePriceList(actor, null, { name: "APP giá Grab", channelIds: [grab.id] });
  ids.list = list.id;
  await savePriceItems(actor, list.id, { items: [{ targetId: ids.beef, price: 125_000 }] });
  const area = await saveArea(actor, null, { name: "APP khu", active: true });
  await bulkCreateTables(actor, {
    areaId: area.id,
    prefix: "APPB",
    start: 1,
    count: 6,
    seats: 4,
  });
  tables = (await prisma.diningTable.findMany({ where: { areaId: area.id } })).map((t) => t.id);
});

afterAll(async () => {
  await updateSettings(actor, {
    "rounding.step": saved["rounding.step"],
    "rounding.mode": saved["rounding.mode"],
  } as never);
  await prisma.priceList.updateMany({
    where: { id: ids.list },
    data: { active: false, deletedAt: new Date() },
  });
  await prisma.salesChannel.updateMany({
    where: { id: { in: [ids.grab, ids.shopee] } },
    data: { active: false },
  });
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "kt:" } },
  });
});

describe("2.7.1 nhập đơn từ app", () => {
  it("giá theo bảng giá của app; tên app, mã đơn hiện ở sơ đồ, phiếu bếp, màn bếp", async () => {
    const code = nextCode();
    const o = await openOrder(actor, {
      type: "DELIVERY",
      channelId: ids.grab,
      appOrderCode: ` #${code.toLowerCase()} `,
    });
    await add(o.id, ids.beef, ids.rice);
    const view = await getOrder(branchId, o.id);
    expect(view).toMatchObject({
      type: "DELIVERY",
      channelName: "Grab thử",
      appOrderCode: code,
      queueNumber: null,
    });
    // Món có giá riêng lấy giá Grab, món không có thì giá niêm yết
    expect(view.items.map((i) => i.unitPrice)).toEqual([125_000, 45_500]);
    expect((await row(o.id)).commissionBp).toBe(2500);
    const floor = (await getFloor(branchId)).orders.find((x) => x.id === o.id)!;
    expect(floor).toMatchObject({ channelName: "Grab thử", appOrderCode: code });

    await sendToKitchen(actor, o.id, null);
    const ticket = await prisma.kitchenTicket.findFirstOrThrow({ where: { orderId: o.id } });
    expect((ticket.lines as { app?: string }).app).toBe(`Grab thử · ${code}`);
    const board = await kitchenBoard(branchId);
    expect(board.items.filter((i) => i.orderId === o.id)[0].where).toBe(`Grab thử · ${code}`);
    await cancel(o.id);
  });

  it("thiếu app, thiếu mã, app đã ngừng dùng thì không mở được; app mới hiện ở thu ngân", async () => {
    await expect(openOrder(actor, { type: "DELIVERY", appOrderCode: "A1" })).rejects.toThrow(
      "Chọn app",
    );
    await expect(openOrder(actor, { type: "DELIVERY", channelId: ids.grab })).rejects.toThrow(
      "mã đơn",
    );
    await expect(
      openOrder(actor, { type: "TAKEAWAY", channelId: ids.grab, appOrderCode: "A1" }),
    ).rejects.toThrow("Chỉ đơn từ app");
    const off = await saveChannel(actor, null, { name: "App tắt", active: false });
    await expect(open(off.id)).rejects.toThrow("không còn dùng");
    const dineIn = (await listChannels(branchId)).find((c) => c.kind === "DINE_IN")!;
    await expect(open(dineIn.id)).rejects.toThrow("không còn dùng");
    const apps = (await getCatalog(branchId)).apps.map((a) => a.name);
    expect(apps).toContain("Grab thử");
    expect(apps).not.toContain("App tắt");
  });

  it("T2.21 trùng mã cùng app trong ngày bị chặn, hai máy nhập cùng lúc chỉ được một đơn", async () => {
    const code = nextCode();
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => open(ids.grab, code)));
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(1);
    const first = (ok[0] as PromiseFulfilledResult<{ id: string; code: string }>).value;
    for (const r of results)
      if (r.status === "rejected")
        expect(r.reason).toMatchObject({
          code: "CONFLICT",
          details: { orderId: first.id, open: true },
        });
    // App khác cùng mã thì được; ngày khác cũng được vì app dùng lại mã ngắn
    const other = await open(ids.shopee, code);
    await prisma.order.update({
      where: { id: other.id },
      data: { businessDay: addDays(await today(branchId), -1) },
    });
    const again = await open(ids.shopee, code);
    // Hủy đơn nhập nhầm thì nhập lại được mã đó
    await cancelOrder(actor, first.id, null, "Nhập nhầm", null);
    const redo = await open(ids.grab, code);
    for (const id of [other.id, again.id, redo.id]) await cancel(id);
  });

  it("tổng khớp số tiền trên app: không tự áp thu khác, không làm tròn", async () => {
    await updateSettings(actor, { "rounding.step": 1000, "rounding.mode": "nearest" } as never);
    const fee = await saveSurcharge(actor, null, {
      name: "APP phí đóng gói",
      type: "AMOUNT",
      value: 10_000,
      autoApply: true,
      orderTypes: ["DINE_IN", "TAKEAWAY"],
    });
    const app = await open(ids.shopee);
    await add(app.id, ids.rice);
    expect((await row(app.id)).total).toBe(45_500);
    expect((await getOrder(branchId, app.id)).totals).toMatchObject({ total: 45_500, rounding: 0 });
    const away = await openOrder(actor, { type: "TAKEAWAY" });
    await add(away.id, ids.rice);
    const takeaway = await row(away.id);
    expect(takeaway.surchargeTotal).toBe(10_000);
    expect(takeaway.total % 1000).toBe(0);
    await deleteSurcharge(actor, fee.id);
    for (const id of [app.id, away.id]) await cancel(id);
  });

  it("T2.21 không xếp bàn, không ghép, không tách, không đổi loại", async () => {
    const app = await open(ids.grab);
    await add(app.id, ids.beef, ids.rice);
    const table = await openOrder(actor, { type: "DINE_IN", tableIds: [tables[0]] });
    await add(table.id, ids.rice);
    const item = (await getOrder(branchId, app.id)).items[0].id;
    await expect(moveTable(actor, app.id, null, { toTableId: tables[1] })).rejects.toThrow(
      "không xếp bàn được",
    );
    await expect(
      changeOrderType(actor, app.id, null, { type: "DINE_IN", tableId: tables[1] }),
    ).rejects.toThrow("không đổi loại được");
    await expect(mergeOrders(actor, table.id, null, { sourceOrderIds: [app.id] })).rejects.toThrow(
      "không ghép được",
    );
    await expect(mergeOrders(actor, app.id, null, { sourceOrderIds: [table.id] })).rejects.toThrow(
      "không ghép được",
    );
    await expect(
      splitOrder(actor, app.id, null, {
        lines: [{ itemId: item, quantity: 1 }],
        target: { kind: "bill" },
      }),
    ).rejects.toThrow("không tách được");
    for (const id of [app.id, table.id]) await cancel(id);
  });

  it("sửa mã giữ giá; đổi app tính lại giá và chiết khấu, món sửa giá tay giữ nguyên, báo bếp", async () => {
    const o = await open(ids.grab);
    await add(o.id, ids.beef, ids.rice);
    const [, rice] = (await getOrder(branchId, o.id)).items;
    await setItemPrice(actor, o.id, null, rice.id, { unitPrice: 40_000, reason: "Thử" }, null);
    await sendToKitchen(actor, o.id, null);
    const fixed = nextCode();
    await updateAppOrder(actor, o.id, null, { channelId: ids.grab, appOrderCode: fixed });
    expect(await row(o.id)).toMatchObject({ appOrderCode: fixed, total: 165_000 });

    const moved = await updateAppOrder(actor, o.id, null, {
      channelId: ids.shopee,
      appOrderCode: fixed,
    });
    expect(moved.repriced).toBe(1);
    expect(await row(o.id)).toMatchObject({
      channelName: "Shopee thử",
      commissionBp: 2200,
      feePerOrder: 2000,
      total: 140_000, // bò về giá niêm yết 100.000, cơm giữ giá sửa tay 40.000
    });
    const notice = await prisma.kitchenTicket.findMany({
      where: { orderId: o.id, kind: "NOTICE" },
      orderBy: { createdAt: "asc" },
    });
    expect((notice.at(-1)!.lines as { reason: string }).reason).toBe(
      `Grab thử · ${fixed} đổi thành Shopee thử · ${fixed}`,
    );
    // Đã thu một phần thì không sửa được nữa
    await pay(o.id, "APP", 50_000);
    await expect(
      updateAppOrder(actor, o.id, null, { channelId: ids.grab, appOrderCode: fixed }),
    ).rejects.toThrow("đã thu");
    const p = await prisma.payment.findFirstOrThrow({ where: { orderId: o.id } });
    await voidPayment(actor, o.id, p.id, null, "Thử", null);
    await cancel(o.id);
  });
});

describe("2.7.2, 2.7.3 app đối soát", () => {
  it("T2.10 tiền không vào két; số phải nhận đúng sau chiết khấu và phí", async () => {
    const before = await computeSummary(
      prisma,
      branchId,
      await prisma.shift.findUniqueOrThrow({ where: { id: shiftId } }),
    );
    const zero = { grab: await channelRow(ids.grab), shopee: await channelRow(ids.shopee) };
    const a = await sell(ids.grab, [ids.beef, ids.rice]); // 170.500
    const b = await sell(ids.shopee, [ids.beef, ids.rice]); // 145.500
    expect([a.total, b.total]).toEqual([170_500, 145_500]);
    const after = await computeSummary(
      prisma,
      branchId,
      await prisma.shift.findUniqueOrThrow({ where: { id: shiftId } }),
    );
    expect(after.expectedCash).toBe(before.expectedCash);
    expect(after.revenue - before.revenue).toBe(316_000);
    const appOf = (s: typeof after) => s.byMethod.find((m) => m.kind === "APP")?.amount ?? 0;
    expect(appOf(after) - appOf(before)).toBe(316_000);
    expect(await row(a.id)).toMatchObject({ status: "COMPLETED", paymentStatus: "PAID" });

    const grab = await channelRow(ids.grab);
    const shopee = await channelRow(ids.shopee);
    expect(grab.net - zero.grab.net).toBe(170_500 - 42_625);
    expect(grab.commission - zero.grab.commission).toBe(42_625);
    expect(shopee.net - zero.shopee.net).toBe(145_500 - 32_010 - 2_000);
    expect(shopee.fee - zero.shopee.fee).toBe(2_000);
    expect(shopee.remaining).toBe(shopee.net - shopee.settled);

    // Báo cáo ca chia doanh thu theo từng app; tìm hóa đơn theo mã đơn app
    const report = await shiftReport(branchId, shiftId);
    expect(report.byType.map((t) => t.label)).toEqual(
      expect.arrayContaining(["Grab thử", "Shopee thử"]),
    );
    const found = await listInvoices(branchId, { q: a.appOrderCode });
    expect(found.rows.map((r) => [r.id, r.label])).toEqual([
      [a.id, `Grab thử · ${a.appOrderCode}`],
    ]);
  });

  it("chỉ dùng cho đơn app, luôn có sẵn, không tắt được", async () => {
    await updatePaymentMethod(actor, method.APP, { name: "App đối soát", active: false });
    const away = await openOrder(actor, { type: "TAKEAWAY" });
    await add(away.id, ids.rice);
    await expect(pay(away.id, "APP", 45_000)).rejects.toThrow("chỉ dùng cho đơn từ app");
    await cancel(away.id);
    const o = await sell(ids.grab, [ids.rice]);
    const p = await prisma.payment.findFirstOrThrow({ where: { orderId: o.id } });
    expect(p).toMatchObject({ kind: "APP", reference: o.appOrderCode });
  });

  it("đổi % ở kênh chỉ áp cho đơn nhập sau", async () => {
    const o = await open(ids.shopee);
    await add(o.id, ids.beef);
    await saveChannel(actor, ids.shopee, {
      name: "Shopee thử",
      commissionBp: 3000,
      feePerOrder: 5000,
    });
    await pay(o.id, "APP", 100_000);
    const line = await prisma.appReceivable.findFirstOrThrow({ where: { orderId: o.id } });
    expect(line).toMatchObject({ commission: 22_000, fee: 2_000, net: 76_000 });
    await saveChannel(actor, ids.shopee, {
      name: "Shopee thử",
      commissionBp: 2200,
      feePerOrder: 2000,
    });
  });

  it("tài xế trả tại quầy không tính phải nhận; trả một phần thì chỉ tính phần qua app", async () => {
    const zero = await channelRow(ids.grab);
    const cash = await open(ids.grab);
    await add(cash.id, ids.beef);
    await pay(cash.id, "CASH", 125_000);
    expect(await prisma.appReceivable.count({ where: { orderId: cash.id } })).toBe(0);
    const part = await open(ids.grab);
    await add(part.id, ids.beef);
    await pay(part.id, "CASH", 25_000);
    await pay(part.id, "APP", 100_000);
    const now = await channelRow(ids.grab);
    expect(now.net - zero.net).toBe(75_000);
    expect(now.counterPaid - zero.counterPaid).toBe(1);
    // Hoàn qua app không vượt phần tiền app đã giữ
    const item = (await getOrder(branchId, part.id)).items[0].id;
    await expect(refund(part.id, "APP", [{ id: item, quantity: 1 }])).rejects.toThrow(
      "chỉ còn hoàn được 100.000đ",
    );
  });

  it("T2.21 hoàn tiền trừ đúng số phải nhận ở ngày lập phiếu; hoàn hết thì về 0, không trừ két", async () => {
    const o = await sell(ids.shopee, [ids.beef, ids.rice]); // 145.500, phải nhận 111.490
    const basis = await refundBasis(branchId, o.id);
    expect(basis.defaultMethodId).toBe(method.APP);
    expect(basis.appRefundable).toBe(145_500);
    const [beef, rice] = (await getOrder(branchId, o.id)).items;
    const cashBefore = (await shiftReport(branchId, shiftId)).cash!.expectedCash;
    await refund(o.id, "APP", [{ id: rice.id, quantity: 1 }]);
    const sum = async () =>
      (await prisma.appReceivable.aggregate({ where: { orderId: o.id }, _sum: { net: true } }))._sum
        .net;
    expect(await sum()).toBe(100_000 - 22_000 - 2_000);
    await refund(o.id, "APP", [{ id: beef.id, quantity: 1 }]);
    expect(await sum()).toBe(0);
    expect((await shiftReport(branchId, shiftId)).cash!.expectedCash).toBe(cashBefore);
    // Đơn thường không hoàn qua app được
    const away = await openOrder(actor, { type: "TAKEAWAY" });
    await add(away.id, ids.beef);
    await pay(away.id, "CASH", (await row(away.id)).total);
    const b2 = await refundBasis(branchId, away.id);
    expect(b2.methods.map((m) => m.kind)).not.toContain("APP");
    expect(b2.appRefundable).toBeNull();
  });

  it("giảm giá đơn thì chiết khấu tính trên số tiền sau giảm", async () => {
    const o = await open(ids.grab);
    await add(o.id, ids.beef);
    await setOrderDiscount(
      actor,
      o.id,
      null,
      { type: "AMOUNT", value: 25_000, reason: "Khuyến mại quán chịu" },
      null,
    );
    await pay(o.id, "APP", 100_000);
    const line = await prisma.appReceivable.findFirstOrThrow({ where: { orderId: o.id } });
    expect(line).toMatchObject({ amount: 100_000, commission: 25_000, net: 75_000 });
  });
});

describe("2.7.4 đối soát", () => {
  let app = "";
  let day = "";
  const old = "2026-11-10";
  const lines = async (from = day, to = day) => (await reconLines(branchId, app, from, to)).lines;
  const receive = (
    picked: { id: string; net: number }[],
    received: number,
    note: string | null = null,
  ) =>
    receivePayout(actor, {
      channelId: app,
      lineIds: picked.map((l) => l.id),
      expected: picked.reduce((s, l) => s + l.net, 0),
      received,
      receivedDay: day,
      note,
    });

  beforeAll(async () => {
    app = (await saveChannel(actor, null, { name: "Đối soát thử", commissionBp: 2000 })).id;
    day = await today(branchId);
  });

  it("T2.21 đánh dấu đã nhận từng đơn, hủy thì số còn lại trở về như cũ", async () => {
    const a = await sell(app, [ids.beef]);
    const b = await sell(app, [ids.beef]);
    await sell(app, [ids.beef]);
    expect(await channelRow(app)).toMatchObject({
      orders: 3,
      gross: 300_000,
      commission: 60_000,
      net: 240_000,
      settled: 0,
      remaining: 240_000,
      openLines: 3,
    });
    // App mới trả hai đơn
    const picked = (await lines()).filter((l) => [a.id, b.id].includes(l.orderId));
    const r = await receive(picked, 160_000);
    expect(r.code).toMatch(/^DS-\d{6}$/);
    expect(await channelRow(app)).toMatchObject({
      settled: 160_000,
      remaining: 80_000,
      openLines: 1,
    });
    // Đơn đã nhận không đánh dấu lần hai
    await expect(receive(picked, 160_000)).rejects.toMatchObject({ code: "CONFLICT" });

    await voidReceipt(actor, r.id, "Chọn nhầm kỳ");
    expect(await channelRow(app)).toMatchObject({ settled: 0, remaining: 240_000, openLines: 3 });
    await expect(voidReceipt(actor, r.id, "Lại")).rejects.toThrow("đã hủy trước đó");
    const report = await reconReport(branchId, {});
    expect(report.receipts.find((x) => x.id === r.id)).toMatchObject({
      expected: 160_000,
      voided: { reason: "Chọn nhầm kỳ" },
    });
    const log = await prisma.auditLog.findMany({ where: { entityId: r.id } });
    expect(log.map((l) => l.action).sort()).toEqual(["app_receipt.create", "app_receipt.void"]);
  });

  it("số app chuyển lệch phải ghi lý do; danh sách cũ trên màn hình thì bị báo tải lại", async () => {
    const picked = (await lines()).filter((l) => !l.receipt);
    await expect(receive(picked, 230_000)).rejects.toThrow("ghi lý do lệch");
    expect((await channelRow(app)).settled).toBe(0); // báo lỗi thì không đơn nào bị đánh dấu
    await expect(
      receivePayout(actor, {
        channelId: app,
        lineIds: picked.map((l) => l.id),
        expected: 999,
        received: 999,
        receivedDay: day,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      receivePayout(actor, {
        channelId: app,
        lineIds: picked.map((l) => l.id),
        expected: 240_000,
        received: 240_000,
        receivedDay: addDays(day, 3),
      }),
    ).rejects.toThrow("tương lai");
    const r = await receive(picked, 230_000, "App trừ quảng cáo");
    expect(r.difference).toBe(-10_000);
    expect(await channelRow(app)).toMatchObject({ settled: 240_000, remaining: 0, openLines: 0 });
  });

  it("hai máy cùng đánh dấu một lúc: chỉ một lần được ghi", async () => {
    await sell(app, [ids.beef]);
    const picked = (await lines()).filter((l) => !l.receipt);
    const before = await prisma.appReceipt.count({ where: { channelId: app } });
    const results = await Promise.allSettled([1, 2, 3].map(() => receive(picked, 80_000)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.appReceipt.count({ where: { channelId: app } })).toBe(before + 1);
  });

  it("đơn đã nhận tiền rồi mới hoàn: phần giảm nằm ở lần nhận sau", async () => {
    const a = await sell(app, [ids.beef, ids.beef]); // phải nhận 160.000
    await receive(
      (await lines()).filter((l) => !l.receipt),
      160_000,
    );
    const items = (await getOrder(branchId, a.id)).items;
    await refund(a.id, "APP", [{ id: items[0].id, quantity: 1 }]);
    expect((await channelRow(app)).remaining).toBe(-80_000);
    const minusOnly = (await lines()).filter((l) => !l.receipt);
    expect(minusOnly).toHaveLength(1);
    expect(minusOnly[0]).toMatchObject({ kind: "REFUND", net: -80_000 });
    await expect(receive(minusOnly, 0, "App trừ")).rejects.toThrow("đang âm");
    await sell(app, [ids.beef, ids.beef]);
    const rest = (await lines()).filter((l) => !l.receipt);
    await receive(rest, 80_000);
    expect((await channelRow(app)).remaining).toBe(0);
  });

  it("kỳ trước còn tiền chưa nhận thì nhắc; lọc theo kỳ chỉ ra đơn của kỳ", async () => {
    const o = await sell(app, [ids.beef]);
    await backdate(o.id, old);
    const now = await channelRow(app, day, day);
    expect(now.earlier).toEqual({ net: 80_000, lines: 1, from: old });
    expect(now.openLines).toBe(0);
    expect(await channelRow(app, old, old)).toMatchObject({ orders: 1, remaining: 80_000 });
    expect((await lines(old, old)).map((l) => l.orderId)).toEqual([o.id]);
  });

  it("kênh còn tiền chưa nhận, còn đơn đang mở thì không xóa được", async () => {
    await expect(deleteChannel(actor, app)).rejects.toThrow("chưa nhận tiền");
    const o = await open(app);
    await expect(deleteChannel(actor, app)).rejects.toThrow("đang mở");
    await cancel(o.id);
    const left = (await lines(old, day)).filter((l) => !l.receipt);
    await receive(left, 80_000);
    await deleteChannel(actor, app);
    // Đã xóa vẫn xem lại được số của kỳ có đơn
    expect(await channelRow(app)).toMatchObject({ deleted: true, name: "Đối soát thử" });
  });

  it("chỉ người xem được báo cáo cả quán mới vào; xuất Excel đủ ba trang", async () => {
    const owner = await loginAs("minh", "chuquan123");
    const ok = await reconRoute.GET(request("/api/app-orders", { token: owner }), noParams);
    expect(ok.status).toBe(200);
    const mai = await loginAs("mai", "1111");
    const no = await reconRoute.GET(request("/api/app-orders", { token: mai }), noParams);
    expect(no.status).toBe(403);
    const write = await receiptsRoute.POST(
      request("/api/app-orders/receipts", { token: mai, body: {} }),
      noParams,
    );
    expect(write.status).toBe(403);

    const file = await reconRoute.GET(
      request("/api/app-orders?export=xlsx", { token: owner }),
      noParams,
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await file.arrayBuffer()) as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Theo app", "Từng đơn", "Lần nhận"]);
    const sums = wb.getWorksheet("Theo app")!;
    const total = sums.lastRow!;
    const report = await reconReport(branchId, {});
    expect(total.getCell(1).value).toBe("Tổng");
    expect(total.getCell(7).value).toBe(report.total.net);
  });
});
