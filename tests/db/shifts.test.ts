import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createCustomer } from "@/modules/payments/customers";
import { book, bookingSchema } from "@/modules/crm/reservations";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { addItems, cancelOrder, openOrder } from "@/modules/orders/orders";
import { collectPayment, completeOrder, voidPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods, updatePaymentMethod } from "@/modules/payments/methods";
import {
  closeShift,
  computeSummary,
  createCashTransaction,
  currentShift,
  getShift,
  listShifts,
  openShift,
  reprintShift,
} from "@/modules/shifts/shifts";
import type { PrintBlock, PrintDoc } from "@/modules/printing/document";
import * as shiftsRoute from "@/app/api/shifts/route";
import * as voidCashRoute from "@/app/api/cash-transactions/[id]/route";
import { ensureSeed, loginAs, noParams, params, request, resetUser, userId } from "./helpers";

// 1B.4 ca và thu chi (KE-HOACH 5.4): T1B.11, T1B.14, T1B.21 và quy tắc đi kèm.

let actor: ReturnType<typeof actorOf>;
let cashier: ReturnType<typeof actorOf>;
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

async function asActor(username: string, secret: string) {
  const token = await loginAs(username, secret);
  const s = (await findSession(token))!;
  return { token, actor: actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null }) };
}

async function dineIn(lines: { productId: string; quantity?: number }[]) {
  const o = await openOrder(actor, { type: "DINE_IN", tableIds: [tables[used++]], guestCount: 2 });
  await addItems(actor, o.id, null, lines);
  return o.id;
}

const pay = (
  orderId: string,
  kind: keyof typeof method,
  amount: number,
  extra: Record<string, unknown> = {},
  who = actor,
) => collectPayment(who, orderId, null, { methodId: method[kind], amount, ...extra });

/** Kết ca đang mở với số đếm đúng bằng lý thuyết (dọn trạng thái giữa các bài). */
async function closeOpen() {
  const open = await prisma.shift.findFirst({ where: { branchId: actor.branchId, openSlot: 1 } });
  if (!open) return;
  const s = await computeSummary(prisma, actor.branchId, open);
  await closeShift(actor, open.id, {
    expectedCash: s.expectedCash,
    countedCash: s.expectedCash,
    print: false,
  });
}

async function printJob(prefix: string) {
  const job = await prisma.outboxJob.findFirst({
    where: { dedupeKey: { startsWith: prefix } },
    orderBy: { createdAt: "desc" },
  });
  return job ? (job.payload as unknown as { doc: PrintDoc; openDrawer?: boolean }) : null;
}

const texts = (doc: PrintDoc) =>
  doc.blocks.flatMap((b: PrintBlock) =>
    b.type === "text" ? [b.text] : b.type === "row" ? [`${b.left} | ${b.right}`] : [],
  );

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa"]) await resetUser(u);
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  ({ token: cashierToken, actor: cashier } = await asActor("mai", "1111"));
  saved = await getSettings(actor.branchId);
  await updateSettings(actor, {
    "rounding.step": 0,
    "order.autoSendOnPayment": true,
    "receipt.autoPrint": false,
    "payment.openDrawerOnCash": false,
  });
  const station = await prisma.station.findFirstOrThrow({
    where: { branchId: actor.branchId, name: "Bếp nóng" },
  });
  const cat = await createCategory(actor, { name: "CA món", stationId: station.id, active: true });
  const mk = async (name: string, price: number) =>
    (
      await saveProduct(actor, null, {
        name,
        categoryId: cat.id,
        price,
        unit: "phần",
        kind: "NORMAL",
        taxRate: "DEFAULT",
        active: true,
      } as never)
    ).id;
  ids.beef = await mk("CA bò lúc lắc", 165000);
  ids.rice = await mk("CA cơm chiên", 95000);
  const area = await saveArea(actor, null, { name: "CA khu", active: true });
  await bulkCreateTables(actor, { areaId: area.id, prefix: "CA", start: 1, count: 20, seats: 4 });
  tables = (
    await prisma.diningTable.findMany({ where: { areaId: area.id }, orderBy: { sortOrder: "asc" } })
  ).map((t) => t.id);
  const methods = await ensurePaymentMethods(actor.branchId);
  for (const m of methods) method[m.kind] = m.id;
  await updatePaymentMethod(actor, method.CARD, {
    name: "Thẻ",
    active: true,
    config: { terminals: ["POS Vietcombank", "POS Techcombank"] },
  });
  await closeOpen();
});

afterAll(async () => {
  await closeOpen();
  await updateSettings(actor, {
    "rounding.step": saved["rounding.step"],
    "order.autoSendOnPayment": saved["order.autoSendOnPayment"],
    "receipt.autoPrint": saved["receipt.autoPrint"],
    "payment.openDrawerOnCash": saved["payment.openDrawerOnCash"],
  });
  await prisma.outboxJob.deleteMany({ where: { type: "print", status: "PENDING" } });
});

describe("T1B.11 chưa mở ca", () => {
  it("vẫn gọi món được nhưng không thu tiền, không lập phiếu thu chi được", async () => {
    expect((await currentShift(actor.branchId)).shift).toBeNull();
    const o = await dineIn([{ productId: ids.rice }]);
    await expect(pay(o, "CASH", 95000)).rejects.toThrow(/Chưa mở ca/);
    await expect(completeOrder(actor, o, null, {})).rejects.toThrow(/Chưa mở ca/);
    await expect(
      createCashTransaction(actor, { kind: "OUT", category: "Mua đá", amount: 50000 }),
    ).rejects.toThrow(/Chưa mở ca/);
    expect(await prisma.payment.count({ where: { orderId: o } })).toBe(0);
  });
});

describe("1B.4.2 mở ca", () => {
  it("mỗi lúc một ca cho cả quán: hai máy bấm mở cùng lúc chỉ một ca được mở", async () => {
    const body = { openingCash: 2_000_000 };
    const [a, b] = await Promise.all([
      shiftsRoute.POST(request("/api/shifts", { token: cashierToken, body }), noParams),
      shiftsRoute.POST(request("/api/shifts", { token: cashierToken, body }), noParams),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const failed = (await (a.status === 409 ? a : b).json()) as { error: { message: string } };
    expect(failed.error.message).toMatch(/đang mở/);
    expect(await prisma.shift.count({ where: { branchId: actor.branchId, openSlot: 1 } })).toBe(1);
    const { shift } = await currentShift(actor.branchId);
    expect(shift).toMatchObject({ status: "OPEN", openedBy: "Mai" });
    expect(shift!.name).toMatch(/^Ca \d+ · \d{2}\/\d{2}$/);
    expect(shift!.summary).toMatchObject({ openingCash: 2_000_000, expectedCash: 2_000_000 });
    // Mở ca thì mở két để bỏ tiền lẻ
    const drawer = await prisma.outboxJob.findUnique({
      where: { dedupeKey: `drawer:shift-open:${shift!.id}` },
    });
    expect(drawer).not.toBeNull();
    await expect(openShift(actor, { openingCash: 0 })).rejects.toThrow(/đang mở/);
  });
});

describe("1B.4.3 phiếu thu, phiếu chi", () => {
  it("lập phiếu có mã, in phiếu kèm mở két; loại Khác cần ghi chú; hủy phiếu cần PIN quản lý", async () => {
    const chi = await createCashTransaction(cashier, {
      kind: "OUT",
      category: "Mua đá",
      amount: 150_000,
      person: "Đại lý đá",
      note: "3 bao",
    });
    expect(chi.code).toMatch(/^PC-\d{6}$/);
    const job = await printJob(`print:cash:${chi.id}`);
    expect(job?.openDrawer).toBe(true);
    expect(texts(job!.doc)).toEqual(
      expect.arrayContaining(["PHIẾU CHI", "Loại | Mua đá", "Số tiền | 150.000đ"]),
    );
    const thu = await createCashTransaction(cashier, {
      kind: "IN",
      category: "Nộp thêm tiền lẻ vào két",
      amount: 200_000,
    });
    expect(thu.code).toMatch(/^PT-\d{6}$/);
    await expect(
      createCashTransaction(cashier, { kind: "OUT", category: "Khác", amount: 20_000 }),
    ).rejects.toThrow(/ghi chú/);

    // Lập nhầm rồi hủy: thu ngân không có quyền hoàn tiền nên cần PIN quản lý
    const wrong = await createCashTransaction(cashier, {
      kind: "OUT",
      category: "Mua rau củ, đồ tươi",
      amount: 999_000,
    });
    const url = `/api/cash-transactions/${wrong.id}`;
    const noPin = await voidCashRoute.DELETE(
      request(url, { method: "DELETE", token: cashierToken, body: { reason: "Gõ nhầm số" } }),
      params({ id: wrong.id }),
    );
    expect(((await noPin.json()) as { error: { code: string } }).error.code).toBe(
      "APPROVAL_REQUIRED",
    );
    const ok = await voidCashRoute.DELETE(
      request(url, {
        method: "DELETE",
        token: cashierToken,
        body: { reason: "Gõ nhầm số" },
        headers: { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) },
      }),
      params({ id: wrong.id }),
    );
    expect(ok.status).toBe(200);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "cash.void", entityId: wrong.id },
    });
    expect(log).toMatchObject({ sensitive: true, approvedById: await userId("hoa") });

    const { shift } = await currentShift(actor.branchId);
    expect(shift!.summary).toMatchObject({ cashIn: 200_000, cashOut: 150_000 });
    expect(shift!.summary.vouchers.map((v) => v.code)).toEqual([chi.code, thu.code]);
  });
});

describe("T1B.14 kết ca", () => {
  it("tiền mặt lý thuyết = đầu ca + thu tiền mặt + phiếu thu − phiếu chi; ghi chênh lệch, đối chiếu thẻ", async () => {
    const shiftId = (await currentShift(actor.branchId)).shift!.id;
    // Đơn 1: tiền mặt khách đưa thừa, tiền thừa không vào két
    const o1 = await dineIn([{ productId: ids.beef }]);
    await pay(o1, "CASH", 165_000, { received: 200_000 }, cashier);
    // Đơn 2: nửa thẻ nửa chuyển khoản
    const o2 = await dineIn([{ productId: ids.beef }, { productId: ids.rice }]);
    await pay(o2, "CARD", 100_000, {
      terminal: "POS Vietcombank",
      cardType: "Visa",
      approvalCode: "AB1234",
    });
    await pay(o2, "BANK", 160_000);
    // Đơn 3: thu một phần rồi hủy ngay trong ca: không tính vào ca
    const o3 = await dineIn([{ productId: ids.rice }]);
    const p3 = await pay(o3, "CASH", 50_000);
    await voidPayment(actor, o3, p3.paymentId, null, "Bấm nhầm", null);
    // Đơn 4 còn mở, thu một phần: tiền vào ca này, đơn chờ ca sau
    const o4 = await dineIn([{ productId: ids.beef }]);
    await pay(o4, "CASH", 65_000);

    const live = (await getShift(actor.branchId, shiftId)).summary;
    // 2.000.000 + 165.000 + 65.000 + 200.000 − 150.000
    expect(live.expectedCash).toBe(2_280_000);
    expect(live).toMatchObject({ cashSales: 230_000, receipts: 2, revenue: 425_000 });
    expect(live.byMethod.map((m) => [m.name, m.amount])).toEqual([
      ["Tiền mặt", 230_000],
      ["Chuyển khoản", 160_000],
      ["Thẻ", 100_000],
    ]);
    expect(live.cards).toEqual([{ terminal: "POS Vietcombank", amount: 100_000, count: 1 }]);
    expect(live.openOrders.count).toBeGreaterThanOrEqual(2);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o1 } })).shiftId).toBe(shiftId);

    // Máy đang xem số cũ: báo để kiểm tra lại
    await expect(
      closeShift(cashier, shiftId, { expectedCash: 2_000_000, countedCash: 2_000_000 }),
    ).rejects.toThrow(/lý thuyết đổi thành 2\.280\.000/);
    // Lệch tiền phải ghi lý do
    const cashCount = [
      { value: 500_000, qty: 4 },
      { value: 200_000, qty: 1 },
      { value: 50_000, qty: 1 },
      { value: 20_000, qty: 1 },
      { value: 5_000, qty: 1 },
    ];
    const short = { expectedCash: 2_280_000, countedCash: 2_275_000, cashCount };
    await expect(closeShift(cashier, shiftId, short)).rejects.toThrow(/thiếu 5\.000đ/);
    await expect(
      closeShift(cashier, shiftId, { ...short, countedCash: 2_280_000, reason: "x" }),
    ).rejects.toThrow(/không khớp/);

    const r = await closeShift(cashier, shiftId, {
      ...short,
      reason: "Thối nhầm cho khách",
      cardSlips: [
        { terminal: "POS Vietcombank", amount: 100_000 },
        { terminal: "POS Techcombank", amount: 20_000 },
      ],
    });
    expect(r.shift).toMatchObject({
      status: "CLOSED",
      closedBy: "Mai",
      countedCash: 2_275_000,
      difference: -5_000,
      diffReason: "Thối nhầm cho khách",
    });
    expect(r.shift.cardCheck).toEqual([
      { terminal: "POS Vietcombank", expected: 100_000, slip: 100_000 },
      { terminal: "POS Techcombank", expected: 0, slip: 20_000 },
    ]);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "shift.close", entityId: shiftId },
    });
    expect(log.sensitive).toBe(true);

    // Phiếu bàn giao ca in ngay khi kết
    const job = await printJob(`print:shift:${shiftId}:`);
    const lines = texts(job!.doc);
    expect(lines).toEqual(
      expect.arrayContaining([
        "PHIẾU BÀN GIAO CA",
        "Số hóa đơn | 2",
        "Tiền đầu ca | 2.000.000",
        "Thu tiền mặt | +230.000",
        "Phiếu thu − phiếu chi | +50.000",
        "Tiền mặt lý thuyết | 2.280.000",
        "Tiền đếm được | 2.275.000",
        "Chênh lệch | −5.000",
        "Lý do: Thối nhầm cho khách",
        "  Phiếu máy POS | 20.000 · lệch +20.000",
      ]),
    );

    // Ca đã kết: không thu, không lập phiếu; đơn đang mở giữ nguyên
    await expect(pay(o4, "CASH", 100_000)).rejects.toThrow(/Chưa mở ca/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o4 } })).status).toBe("OPEN");
    await expect(closeShift(cashier, shiftId, { expectedCash: 0, countedCash: 0 })).rejects.toThrow(
      /đã kết/,
    );

    // Ca mới trong cùng ngày bán hàng là Ca 2; số liệu ca cũ giữ nguyên như lúc kết
    const next = await openShift(actor, { openingCash: 1_000_000 });
    const first = await getShift(actor.branchId, shiftId);
    expect(next.shift.businessDay).toBe(first.businessDay);
    expect(Number(next.shift.name.split(" ")[1])).toBe(Number(first.name.split(" ")[1]) + 1);
    await pay(o4, "CASH", 100_000);
    expect((await getShift(actor.branchId, shiftId)).summary.expectedCash).toBe(2_280_000);

    // In lại phiếu bàn giao, ghi nhật ký
    await reprintShift(actor, shiftId);
    const again = await printJob(`print:shift:${shiftId}:`);
    expect(texts(again!.doc)).toContain("(IN LẠI)");
    expect(
      await prisma.auditLog.count({ where: { action: "shift.reprint", entityId: shiftId } }),
    ).toBe(1);
  });
});

describe("T1B.21 hủy khoản của ca trước", () => {
  it("trừ vào ca đang mở, ca cũ không đổi", async () => {
    const before = (await currentShift(actor.branchId)).shift!;
    const o = await dineIn([{ productId: ids.beef }]);
    const p = await pay(o, "CASH", 60_000);
    await closeOpen();
    const closed = await getShift(actor.branchId, before.id);
    const next = (await openShift(actor, { openingCash: 500_000 })).shift;

    await voidPayment(actor, o, p.paymentId, null, "Khách đổi sang chuyển khoản", null);
    const now = (await getShift(actor.branchId, next.id)).summary;
    expect(now).toMatchObject({ cashVoids: 60_000, expectedCash: 440_000 });
    expect(now.byMethod).toEqual([{ kind: "CASH", name: "Tiền mặt", amount: -60_000, count: 0 }]);
    expect((await getShift(actor.branchId, before.id)).summary).toEqual(closed.summary);
    const voided = await prisma.payment.findUniqueOrThrow({ where: { id: p.paymentId } });
    expect(voided).toMatchObject({ shiftId: before.id, voidShiftId: next.id });
  });
});

describe("1B.4.5 danh sách ca", () => {
  it("bộ lọc ca cá nhân đúng, thu ngân không truy cập danh sách ca quản lý", async () => {
    const all = await listShifts(actor.branchId, {});
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all[0].status).toBe("OPEN");
    const mine = await listShifts(actor.branchId, { onlyUser: await userId("mai") });
    expect(mine.length).toBeGreaterThanOrEqual(1);
    expect(mine.every((s) => s.openedBy === "Mai" || s.closedBy === "Mai")).toBe(true);
    expect(mine.length).toBeLessThan(all.length);
    const res = await shiftsRoute.GET(request("/api/shifts", { token: cashierToken }), noParams);
    expect(res.status).toBe(403);
  });
});

describe("Đối soát tiền cọc trên phiếu bàn giao", () => {
  const booking = (data: unknown) => book(actor, bookingSchema.parse(data), null);
  async function reserve(customerId: string, deposit: number, method: "CASH" | "BANK") {
    return booking({
      action: "book",
      customerId,
      tableId: tables[used++],
      deposit,
      method,
      guests: 2,
      startAt: new Date().toISOString(),
      duration: 60,
      items: [{ productId: ids.rice, quantity: 1 }],
    });
  }

  async function finish(id: string, amount: number) {
    const result = await closeShift(actor, id, {
      expectedCash: amount,
      countedCash: amount,
      print: true,
    });
    expect(result.printError).toBeNull();
    const job = await printJob(`print:shift:${id}:`);
    return { summary: result.shift.summary, lines: texts(job!.doc) };
  }

  it("tách cọc nhiều ca trên cùng phiếu đặt, không cộng lại vào két, in lại giữ nguyên", async () => {
    await closeOpen();
    const customer = await createCustomer(actor, { name: "Khách ca A", phone: "0909556101" });
    const a = (await openShift(actor, { openingCash: 100000 })).shift;
    const first = await reserve(customer.id, 20000, "CASH");
    const day1 = await finish(a.id, 120000);
    expect(day1.summary).toMatchObject({ cashIn: 20000, cashSales: 0, revenue: 0 });
    expect(day1.lines).toEqual(
      expect.arrayContaining([
        "Cọc nhận trong ca | 20.000",
        "Cọc ca trước đã trừ | 0",
        "Tổng cọc đang giữ | 20.000",
        "Tiền mặt lý thuyết | 120.000",
      ]),
    );

    const b = (await openShift(actor, { openingCash: 0 })).shift;
    await booking({ action: "deposit", id: first.id, method: "CASH", amount: 15000 });
    const waiting = await reserve(customer.id, 50000, "BANK");
    expect((await getShift(actor.branchId, b.id)).summary.deposits?.held).toEqual({
      total: 85000,
      bookings: 2,
    });
    const { orderId } = await booking({ action: "arrive", id: first.id });
    // Đã nhận bàn thì bỏ khỏi số chờ, ngay cả khi chưa thu thêm tiền.
    expect((await getShift(actor.branchId, b.id)).summary.deposits?.held).toEqual({
      total: 50000,
      bookings: 1,
    });
    await pay(orderId!, "CASH", 60000);
    const day2 = await finish(b.id, 75000);
    expect(day2.summary).toMatchObject({
      cashIn: 15000,
      cashSales: 60000,
      revenue: 95000,
      expectedCash: 75000,
      deposits: {
        receivedCash: 15000,
        receivedBank: 50000,
        appliedPrevious: 20000,
        appliedCurrent: 15000,
      },
    });
    expect(day2.lines).toEqual(
      expect.arrayContaining([
        "Đối soát tiền cọc",
        "Cọc nhận trong ca | 65.000",
        "· Tiền mặt (phiếu thu) | 15.000",
        "· Chuyển khoản | 50.000",
        "Cọc ca trước đã trừ | 20.000",
        "Cọc ca này đã trừ | 15.000",
        "Tổng cọc đang giữ | 50.000",
        "Tiền mặt lý thuyết | 75.000",
        "Chênh lệch | 0",
      ]),
    );
    expect(day2.lines).not.toContain("Cọc đặt bàn | 35.000");
    const c = (await openShift(actor, { openingCash: 0 })).shift;
    const next = await booking({ action: "arrive", id: waiting.id });
    await pay(next.orderId!, "BANK", 45000);
    const day3 = await finish(c.id, 0);
    expect(day3.lines).toEqual(
      expect.arrayContaining([
        "Cọc nhận trong ca | 0",
        "Cọc ca trước đã trừ | 50.000",
        "Tổng cọc đang giữ | 0",
      ]),
    );
    expect((await getShift(actor.branchId, b.id)).summary).toEqual(day2.summary);
    await reprintShift(actor, b.id);
    const reprinted = texts((await printJob(`print:shift:${b.id}:`))!.doc);
    expect(reprinted).toContain("(IN LẠI)");
    expect(reprinted.filter((line) => line !== "(IN LẠI)")).toEqual(day2.lines);
    // Ca cũ không có số dư bàn giao: tránh lấy số dư hiện tại thay cho số lúc kết ca.
    const expectedLegacy = JSON.parse(JSON.stringify(day2.summary));
    delete expectedLegacy.deposits.held;
    for (const hasDepositDetails of [true, false]) {
      const legacy = structuredClone(expectedLegacy);
      if (!hasDepositDetails) delete legacy.deposits;
      await prisma.shift.update({ where: { id: b.id }, data: { summary: legacy } });
      expect((await getShift(actor.branchId, b.id)).summary).toEqual(expectedLegacy);
      await reprintShift(actor, b.id);
      const doc = (await printJob(`print:shift:${b.id}:`))!.doc;
      expect(texts(doc).some((l) => l.startsWith("Tổng cọc đang giữ"))).toBe(false);
      expect((await prisma.shift.findUniqueOrThrow({ where: { id: b.id } })).summary).toEqual(
        legacy,
      );
    }
  });

  it("bàn giao qua ca không có giao dịch, gồm cọc xa ngày và bỏ qua phiếu chưa cọc", async () => {
    await closeOpen();
    const customer = await createCustomer(actor, {
      name: "Khách chờ nhận bàn",
      phone: "0909556110",
    });
    const a = (await openShift(actor, { openingCash: 0 })).shift;
    const first = await reserve(customer.id, 20000, "CASH");
    await booking({ action: "deposit", id: first.id, method: "CASH", amount: 10000 });
    const future = (deposit: number) =>
      booking({
        action: "book",
        customerId: customer.id,
        tableId: null,
        guests: 3,
        startAt: new Date(Date.now() + 10 * 86400000).toISOString(),
        duration: 60,
        deposit,
        method: "BANK",
      });
    const waiting = await future(50000);
    const noDeposit = await future(0);
    const day1 = await finish(a.id, 30000);
    expect(day1.summary.deposits?.held).toEqual({ total: 80000, bookings: 2 });

    const b = (await openShift(actor, { openingCash: 0 })).shift;
    const day2 = await finish(b.id, 0);
    expect(day2.summary).toMatchObject({
      deposits: { held: { total: 80000, bookings: 2 }, receivedCash: 0, receivedBank: 0 },
      cashIn: 0,
      cashSales: 0,
      expectedCash: 0,
      revenue: 0,
    });
    expect(day2.lines).toContain("Tổng cọc đang giữ | 80.000");
    expect(day2.lines).not.toContain("Cọc nhận trong ca | 80.000");

    const c = (await openShift(actor, { openingCash: 30000 })).shift;
    const live = async () => (await getShift(actor.branchId, c.id)).summary.deposits?.held;
    const cancel = (id: string, keep = 0) =>
      booking({ action: "cancel", id, keep, reason: "Khách hủy" });
    await cancel(noDeposit.id);
    await cancel(waiting.id, 10000);
    expect(await live()).toEqual({ total: 30000, bookings: 1 });
    const { orderId } = await booking({ action: "arrive", id: first.id });
    expect(await live()).toEqual({ total: 0, bookings: 0 });
    await cancelOrder(actor, orderId!, null, "Nhận nhầm bàn", null);
    expect(await live()).toEqual({ total: 30000, bookings: 1 });
    await cancel(first.id);
    const day3 = await finish(c.id, 0);
    expect(day3.summary.deposits?.held).toEqual({ total: 0, bookings: 0 });
    await reprintShift(actor, b.id);
    expect(texts((await printJob(`print:shift:${b.id}:`))!.doc)).toContain(
      "Tổng cọc đang giữ | 80.000",
    );
  });

  it("cọc vượt tiền đơn chỉ trừ đến tổng hóa đơn, tách tiền trả lại và loại khoản giữ cọc", async () => {
    await closeOpen();
    const customer = await createCustomer(actor, { name: "Khách ca B", phone: "0909556102" });
    await openShift(actor, { openingCash: 0 });
    const first = await reserve(customer.id, 80000, "CASH");
    await closeOpen();
    const b = (await openShift(actor, { openingCash: 0 })).shift;
    await booking({ action: "deposit", id: first.id, amount: 40000, method: "CASH" });
    const { orderId } = await booking({ action: "arrive", id: first.id });
    await completeOrder(actor, orderId!, null, { print: false });
    const cancelled = await reserve(customer.id, 50000, "BANK");
    await booking({ action: "cancel", id: cancelled.id, keep: 10000, reason: "Khách hủy" });
    const result = await finish(b.id, 15000);
    expect(result.summary).toMatchObject({
      cashIn: 40000,
      cashOut: 25000,
      cashSales: 0,
      revenue: 95000,
    });
    expect(result.lines).toEqual(
      expect.arrayContaining([
        "Cọc nhận trong ca | 90.000",
        "Hoàn cọc tiền mặt | −25.000",
        "Hoàn cọc chuyển khoản | −40.000",
        "Cọc ca trước đã trừ | 80.000",
        "Cọc ca này đã trừ | 15.000",
      ]),
    );
  });

  it("hủy và thu lại trong ca hoặc sang ca mới không trừ cọc trùng", async () => {
    await closeOpen();
    const customer = await createCustomer(actor, { name: "Khách ca C", phone: "0909556103" });
    const a = (await openShift(actor, { openingCash: 0 })).shift;
    const first = await reserve(customer.id, 20000, "BANK");
    const id = (await booking({ action: "arrive", id: first.id })).orderId!;
    const attempt = await pay(id, "CASH", 10000);
    await voidPayment(actor, id, attempt.paymentId, null, "Nhập nhầm", null);
    expect((await getShift(actor.branchId, a.id)).summary.deposits).toMatchObject({
      receivedBank: 20000,
      appliedCurrent: 0,
      appliedPrevious: 0,
      reversedPrevious: 0,
    });
    const partial = await pay(id, "CASH", 10000);
    const original = await finish(a.id, 10000);
    expect(original.summary.deposits?.appliedCurrent).toBe(20000);
    const b = (await openShift(actor, { openingCash: 10000 })).shift;
    await voidPayment(actor, id, partial.paymentId, null, "Thu lại", null);
    await pay(id, "CASH", 75000);
    const result = await finish(b.id, 75000);
    expect(result.lines).toEqual(
      expect.arrayContaining([
        "Cọc nhận trong ca | 0",
        "Cọc ca trước đã trừ | 20.000",
        "Hủy trừ cọc ca trước | −20.000",
      ]),
    );
    expect((await getShift(actor.branchId, a.id)).summary).toEqual(original.summary);
  });
});
