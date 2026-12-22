import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { defaultSettings } from "@/modules/settings/registry";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { addItems, openOrder } from "@/modules/orders/orders";
import { getPosSetup } from "@/modules/orders/pos-setup";
import { collectPayment, printProvisional, reprintReceipt } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import {
  closeShift,
  createCashTransaction,
  openDrawerManually,
  reprintShift,
} from "@/modules/shifts/shifts";
import { createRefund, refundBasis } from "@/modules/refunds/refunds";
import { dayReport, today } from "@/modules/reports/sales";
import { printSalesReport } from "@/modules/reports/print";
import { renderDoc, renderSvg } from "@/modules/printing/render";
import { sampleReceipt } from "@/modules/printing/samples";
import * as provisionalRoute from "@/app/api/orders/[id]/provisional/route";
import * as printTestRoute from "@/app/api/admin/print-test/route";
import * as templateTestRoute from "@/app/api/admin/print-templates/[kind]/test/route";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  noParams,
  params,
  request,
  resetUser,
} from "./helpers";

// In bằng hộp thoại của trình duyệt (KE-HOACH quyết định 114): máy chủ trả phiếu về cho trang đang mở,
// không gửi lệnh tới máy in mạng; phiếu bếp vẫn theo công tắc riêng.

let actor: ReturnType<typeof actorOf>;
let owner = "";
let cashier = "";
let waiter = "";
let cash = "";
let beef = "";
let tables: string[] = [];
let used = 0;
let saved: Awaited<ReturnType<typeof getSettings>>;

const paperJobs = () =>
  prisma.outboxJob.findMany({
    where: { branchId: actor.branchId, type: "print", NOT: { dedupeKey: { startsWith: "kt:" } } },
  });
const kitchenJobs = () =>
  prisma.outboxJob.count({
    where: { branchId: actor.branchId, type: "print", dedupeKey: { startsWith: "kt:" } },
  });
const pay = (orderId: string, amount: number, extra: object = {}, key?: string) =>
  collectPayment(actor, orderId, null, { methodId: cash, amount, ...extra }, key);

async function dineIn(quantity = 1) {
  const o = await openOrder(actor, {
    type: "DINE_IN",
    tableIds: [tables[used++]],
    guestCount: 2,
  });
  await addItems(actor, o.id, null, [{ productId: beef, quantity }]);
  return o.id;
}

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "tuan", "hoa"]) await resetUser(u);
  owner = await loginAs("minh", "chuquan123");
  cashier = await loginAs("mai", "1111");
  waiter = await loginAs("tuan", "3333", "app");
  const s = (await findSession(owner))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  saved = await getSettings(actor.branchId);
  const station = await prisma.station.findFirstOrThrow({
    where: { branchId: actor.branchId, name: "Bếp nóng" },
  });
  const cat = await createCategory(actor, { name: "TD món", stationId: station.id, active: true });
  beef = (
    await saveProduct(actor, null, {
      name: "TD bò lúc lắc",
      categoryId: cat.id,
      price: 165000,
      unit: "phần",
      kind: "NORMAL",
      taxRate: "DEFAULT",
      active: true,
    } as never)
  ).id;
  const area = await saveArea(actor, null, { name: "TD khu", active: true });
  await bulkCreateTables(actor, { areaId: area.id, prefix: "TD", start: 1, count: 20, seats: 4 });
  tables = (await prisma.diningTable.findMany({ where: { areaId: area.id } })).map((t) => t.id);
  cash = (await ensurePaymentMethods(actor.branchId)).find((m) => m.kind === "CASH")!.id;
  await ensureOpenShift(actor);
});

beforeEach(async () => {
  await updateSettings(actor, {
    "receipt.printVia": "browser",
    "receipt.browserPaper": 80,
    "receipt.copies": 1,
    "receipt.autoPrint": true,
    "payment.openDrawerOnCash": true,
    "kitchen.printEnabled": true,
    "rounding.step": 0,
  });
  await prisma.outboxJob.deleteMany({ where: { type: "print" } });
});

afterAll(async () => {
  await updateSettings(actor, {
    "receipt.printVia": "printer",
    "receipt.browserPaper": saved["receipt.browserPaper"],
    "receipt.copies": saved["receipt.copies"],
    "receipt.autoPrint": saved["receipt.autoPrint"],
    "payment.openDrawerOnCash": saved["payment.openDrawerOnCash"],
    "kitchen.printEnabled": saved["kitchen.printEnabled"],
    "rounding.step": saved["rounding.step"],
  });
  await prisma.outboxJob.deleteMany({ where: { type: "print" } });
});

describe("Phiếu dạng nét cho trình duyệt", () => {
  it("cùng kích thước với ảnh gửi máy in nhiệt, chữ đã thành nét, phiếu không quá nặng", async () => {
    const doc = sampleReceipt({ name: "Nhà hàng Thử", address: "12 Lê Lợi, Quận 1" });
    for (const paper of [80, 58] as const) {
      const [svg, png] = await Promise.all([renderSvg(doc, paper), renderDoc(doc, paper)]);
      expect(svg).toMatch(/^<\?xml[^>]*><svg /);
      expect(svg).toContain(`width="${png.width}" height="${png.height}"`);
      expect(svg).not.toContain("<text");
      expect(svg.match(/<path /g)!.length).toBeGreaterThan(100);
      expect(svg.length).toBeLessThan(700_000);
    }
  });

  it("giữ nguyên ảnh logo và tỷ lệ của logo", async () => {
    const dot =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const svg = await renderSvg(
      { title: "Logo", blocks: [{ type: "image", dataUrl: dot, width: 200 }] },
      80,
    );
    expect(svg).toContain("data:image/png;base64,");
    expect(svg).toMatch(/matrix\(200 0 0 200 188 8\)/);
  });
});

describe("Hóa đơn, tạm tính in từ trình duyệt", () => {
  it("là cách in mặc định của quán mới", () => {
    expect(defaultSettings()).toMatchObject({
      "receipt.printVia": "browser",
      "receipt.browserPaper": 80,
    });
  });

  it("tạm tính trả phiếu về trang, đếm lần in, không cần máy in hóa đơn; phiếu bếp vẫn ra máy in bếp", async () => {
    // Máy in của quán chỉ còn dùng cho bếp
    const printers = await prisma.printer.findMany({ where: { branchId: actor.branchId } });
    for (const p of printers)
      await prisma.printer.update({ where: { id: p.id }, data: { purposes: ["kitchen"] } });
    try {
      const id = await dineIn();
      const r = await printProvisional(actor, id, null);
      expect(r).toMatchObject({ count: 1, printer: null });
      expect(r.slip).toMatchObject({ paper: 80, copies: 1 });
      expect(r.slip!.title).toMatch(/tạm tính/i);
      expect(await paperJobs()).toEqual([]);
      expect(await kitchenJobs()).toBe(1);
      expect(
        (await prisma.order.findUniqueOrThrow({ where: { id } })).provisionalAt,
      ).not.toBeNull();
      expect((await printProvisional(actor, id, null)).count).toBe(2);
    } finally {
      for (const p of printers)
        await prisma.printer.update({
          where: { id: p.id },
          data: { purposes: p.purposes as string[] },
        });
    }
  });

  it("tắt in phiếu bếp thì không còn lệnh in nào nhưng vẫn in được tạm tính", async () => {
    await updateSettings(actor, { "kitchen.printEnabled": false });
    const r = await printProvisional(actor, await dineIn(), null);
    expect(r.slip).not.toBeNull();
    expect(await prisma.outboxJob.count({ where: { type: "print" } })).toBe(0);
  });

  it("thu đủ trả hóa đơn theo số liên và khổ giấy; gửi lại cùng lệnh vẫn có phiếu, không thu hai lần", async () => {
    await updateSettings(actor, { "receipt.copies": 2, "receipt.browserPaper": 58 });
    const id = await dineIn();
    const first = await pay(id, 165000, { received: 200000 }, "td-pay-1");
    expect(first).toMatchObject({ completed: true, change: 35000, printError: null });
    expect(first.slip).toMatchObject({ paper: 58, copies: 2 });
    const again = await pay(id, 165000, { received: 200000 }, "td-pay-1");
    expect(again.slip).toMatchObject({ copies: 2 });
    expect(await prisma.payment.count({ where: { orderId: id } })).toBe(1);
    // Trình duyệt không mở được két: bỏ qua, không coi là lỗi
    expect(await paperJobs()).toEqual([]);

    const copy = await reprintReceipt(actor, id);
    expect(copy).toMatchObject({ printer: null, slip: { copies: 1 } });
    expect(
      await prisma.auditLog.count({ where: { action: "order.reprint_receipt", entityId: id } }),
    ).toBe(1);
  });

  it("thu một phần hoặc bỏ chọn in thì không có phiếu", async () => {
    const id = await dineIn(2);
    expect(await pay(id, 100000)).toMatchObject({ completed: false, printError: null, slip: null });
    expect(await pay(id, 230000, { print: false })).toMatchObject({
      completed: true,
      printError: null,
      slip: null,
    });
  });

  it("đổi sang máy in mạng thì gửi lệnh như trước và không trả phiếu", async () => {
    await updateSettings(actor, { "receipt.printVia": "printer" });
    const id = await dineIn();
    const r = await printProvisional(actor, id, null);
    expect(r.printer).toBeTruthy();
    expect(r.slip).toBeNull();
    expect((await paperJobs()).map((j) => j.dedupeKey)).toEqual([`print:provisional:${id}:1`]);
  });
});

describe("Các phiếu khác của quầy", () => {
  it("phiếu chi, phiếu hoàn, báo cáo và phiếu bàn giao ca cùng in từ trình duyệt", async () => {
    const voucher = await createCashTransaction(actor, {
      kind: "OUT",
      category: "Mua hàng, đi chợ",
      amount: 50000,
      print: true,
    } as never);
    expect(voucher).toMatchObject({ printError: null, slip: { copies: 1 } });

    const id = await dineIn();
    await pay(id, 165000, { print: false });
    const basis = await refundBasis(actor.branchId, id);
    const refund = await createRefund(actor, null, {
      orderId: id,
      lines: basis.lines.map((l) => ({ id: l.id, quantity: 1 })),
      surchargeIds: [],
      methodId: cash,
      reason: "Món không đúng",
      print: true,
    } as never);
    expect(refund).toMatchObject({ printError: null });
    expect(refund.slip!.title).toMatch(/hoàn/i);

    const report = await dayReport(actor.branchId, await today(actor.branchId));
    expect((await printSalesReport(actor, report)).slip).not.toBeNull();

    const shiftId = await ensureOpenShift(actor);
    const view = (await reprintShift(actor, shiftId)).slip;
    expect(view).not.toBeNull();
    expect(await paperJobs()).toEqual([]);
  });

  it("kết ca trả phiếu bàn giao, mở ca sau không báo lỗi két", async () => {
    const shiftId = await ensureOpenShift(actor);
    const { getShift } = await import("@/modules/shifts/shifts");
    const expected = (await getShift(actor.branchId, shiftId)).summary.expectedCash;
    const r = await closeShift(actor, shiftId, {
      expectedCash: expected,
      countedCash: expected,
      print: true,
    } as never);
    expect(r).toMatchObject({ printError: null });
    expect(r.slip).not.toBeNull();
    const { openShift } = await import("@/modules/shifts/shifts");
    expect(await openShift(actor, { openingCash: 500000 })).toMatchObject({ printError: null });
    expect(await paperJobs()).toEqual([]);
  });

  it("bấm Mở két báo rõ không mở được và không ghi nhật ký mở két", async () => {
    const opened = () => prisma.auditLog.count({ where: { action: "cash.drawer_open" } });
    const before = await opened();
    await expect(openDrawerManually(actor, { reason: "Đổi tiền lẻ" }, null)).rejects.toThrow(
      /không mở được két/,
    );
    expect(await opened()).toBe(before);
  });
});

describe("Qua API", () => {
  it("ứng dụng phục vụ được báo nhờ thu ngân in, không tính là đã in; thu ngân thì in được", async () => {
    const id = await dineIn();
    const call = (token: string, headers?: Record<string, string>) =>
      provisionalRoute.POST(
        request(`/api/orders/${id}/provisional`, { token, body: {}, headers }),
        params({ id }),
      );
    const denied = await call(waiter, { "x-client": "app" });
    expect(denied.status).toBe(422);
    expect((await denied.json()).error.message).toContain("máy thu ngân");
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).provisionalCount).toBe(0);

    const ok = await call(cashier);
    expect(ok.status).toBe(200);
    expect((await ok.json()).slip.svg).toContain("<svg ");

    // Có máy in mạng thì phục vụ in thẳng như trước
    await updateSettings(actor, { "receipt.printVia": "printer" });
    expect((await call(waiter, { "x-client": "app" })).status).toBe(200);
  });

  it("in thử hóa đơn và mẫu in bằng trình duyệt", async () => {
    const test = await printTestRoute.POST(
      request("/api/admin/print-test", { token: owner, body: { printerId: null } }),
      noParams,
    );
    expect((await test.json()).slip).toMatchObject({ title: "In thử", paper: 80, copies: 1 });
    const template = await templateTestRoute.POST(
      request("/api/admin/print-templates/RECEIPT/test", {
        token: owner,
        body: { printerId: null, paperWidth: 58 },
      }),
      params({ kind: "RECEIPT" }),
    );
    expect(await template.json()).toMatchObject({ printer: null, slip: { paper: 58 } });
    expect(await paperJobs()).toEqual([]);
  });

  it("màn thu ngân biết cách in và máy in nào đang gắn với khu bếp", async () => {
    const setup = await getPosSetup(actor.branchId);
    expect(setup.payment.printVia).toBe("browser");
    const station = await prisma.station.findFirstOrThrow({
      where: { branchId: actor.branchId, name: "Bếp nóng" },
    });
    expect(setup.printers.find((p) => p.id === station.printerId)?.kitchen).toBe(true);
  });
});
