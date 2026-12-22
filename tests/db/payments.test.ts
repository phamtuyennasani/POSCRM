import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, transaction } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { updateSettings, getSettings } from "@/modules/settings/settings";
import {
  addItems,
  cancelOrder,
  openOrder,
  sendToKitchen,
  updateItem,
} from "@/modules/orders/orders";
import { moveTable, splitOrder } from "@/modules/orders/table-ops";
import { setOrderDiscount } from "@/modules/orders/discounts";
import { getFloor, getOrder } from "@/modules/orders/queries";
import {
  collectPayment,
  completeOrder,
  printProvisional,
  reprintReceipt,
} from "@/modules/payments/payments";
import { ensurePaymentMethods, updatePaymentMethod } from "@/modules/payments/methods";
import { createCustomer, searchCustomers, setOrderCustomer } from "@/modules/payments/customers";
import { parseVietQr } from "@/modules/payments/vietqr";
import { book, bookingSchema } from "@/modules/crm/reservations";
import { splitShares } from "@/modules/payments/split";
import type { PrintBlock, PrintDoc } from "@/modules/printing/document";
import * as paymentsRoute from "@/app/api/orders/[id]/payments/route";
import * as voidRoute from "@/app/api/orders/[id]/payments/[paymentId]/route";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  params,
  request,
  resetUser,
  userId,
} from "./helpers";

// 1B.3 thanh toán (KE-HOACH 5.4, 5.5): T1B.9, T1B.10, T1B.12, T1B.16 đến T1B.18 và quy tắc đi kèm.

let actor: ReturnType<typeof actorOf>;
let cashierToken: string;
const ids: Record<string, string> = {};
const method: Record<"CASH" | "BANK" | "CARD" | "APP", string> = {
  CASH: "",
  BANK: "",
  CARD: "",
  APP: "",
};
let tables: string[] = [];
let used = 0;
let saved: Awaited<ReturnType<typeof getSettings>>;

const freeTable = () => tables[used++];
const BANK = { bankBin: "970436", accountNo: "0071000123456", accountName: "Nha hang thu" };

async function dineIn(lines: { productId: string; quantity?: number }[], tableId = freeTable()) {
  const o = await openOrder(actor, { type: "DINE_IN", tableIds: [tableId], guestCount: 2 });
  await addItems(actor, o.id, null, lines);
  return { id: o.id, tableId };
}

async function row(orderId: string) {
  return prisma.order.findUniqueOrThrow({ where: { id: orderId } });
}

async function printJob(dedupeKey: string) {
  const job = await prisma.outboxJob.findUnique({ where: { dedupeKey } });
  return job
    ? (job.payload as unknown as {
        doc: PrintDoc;
        openDrawer?: boolean;
        copies?: number;
        drawerOnly?: boolean;
      })
    : null;
}

const texts = (doc: PrintDoc) =>
  doc.blocks.flatMap((b: PrintBlock) =>
    b.type === "text" ? [b.text] : b.type === "row" ? [`${b.left} | ${b.right}`] : [],
  );

const pay = (
  orderId: string,
  kind: keyof typeof method,
  amount: number,
  extra: Record<string, unknown> = {},
  key?: string,
) => collectPayment(actor, orderId, null, { methodId: method[kind], amount, ...extra }, key);

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa"]) await resetUser(u);
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  cashierToken = await loginAs("mai", "1111");
  saved = await getSettings(actor.branchId);
  await updateSettings(actor, {
    "rounding.step": 0,
    "tax.method": "DEDUCTION",
    "tax.pricesIncludeTax": true,
    "order.autoSendOnPayment": true,
    "order.autoSendOnProvisional": true,
  });
  const station = await prisma.station.findFirstOrThrow({
    where: { branchId: actor.branchId, name: "Bếp nóng" },
  });
  const cat = await createCategory(actor, { name: "TT món", stationId: station.id, active: true });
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
  ids.beef = await mk("TT bò lúc lắc", 165000);
  ids.rice = await mk("TT cơm chiên", 95000);
  ids.tea = await mk("TT trà đá", 5000);
  const area = await saveArea(actor, null, { name: "TT khu", active: true });
  await bulkCreateTables(actor, { areaId: area.id, prefix: "TT", start: 1, count: 30, seats: 4 });
  tables = (
    await prisma.diningTable.findMany({ where: { areaId: area.id }, orderBy: { sortOrder: "asc" } })
  ).map((t) => t.id);
  const methods = await ensurePaymentMethods(actor.branchId);
  for (const m of methods) method[m.kind] = m.id;
  await updatePaymentMethod(actor, method.BANK, {
    name: "Chuyển khoản",
    active: true,
    config: BANK,
  });
  await updatePaymentMethod(actor, method.CARD, {
    name: "Thẻ",
    active: true,
    config: { terminals: ["POS Vietcombank", "POS Techcombank"] },
  });
  await ensureOpenShift(actor);
});

afterAll(async () => {
  await updateSettings(actor, {
    "rounding.step": saved["rounding.step"],
    "tax.method": saved["tax.method"],
    "tax.pricesIncludeTax": saved["tax.pricesIncludeTax"],
    "order.autoSendOnPayment": saved["order.autoSendOnPayment"],
    "order.autoSendOnProvisional": saved["order.autoSendOnProvisional"],
  });
  await prisma.outboxJob.deleteMany({ where: { type: "print", status: "PENDING" } });
});

describe("T1B.9 thu tiền nhiều hình thức", () => {
  it("tổng các hình thức bằng tổng phải trả; tiền mặt trả thừa ra đúng tiền thừa; thu đủ thì đơn hoàn tất", async () => {
    const o = await dineIn([{ productId: ids.beef, quantity: 2 }, { productId: ids.rice }]);
    await sendToKitchen(actor, o.id, null);
    expect((await row(o.id)).total).toBe(425000);

    const a = await pay(o.id, "BANK", 200000);
    expect(a).toMatchObject({ completed: false, paidTotal: 200000, remaining: 225000 });
    expect(await row(o.id)).toMatchObject({ paymentStatus: "PARTIAL", status: "OPEN" });
    const bankPay = await prisma.payment.findUniqueOrThrow({ where: { id: a.paymentId } });
    expect(bankPay.reference).toMatch(/^DH/);

    const b = await pay(o.id, "CASH", 225000, { received: 500000 });
    expect(b).toMatchObject({ completed: true, change: 275000, remaining: 0 });
    const done = await row(o.id);
    expect(done).toMatchObject({ status: "COMPLETED", paymentStatus: "PAID", paidTotal: 425000 });
    expect(done.completedAt).not.toBeNull();
    const payments = await prisma.payment.findMany({ where: { orderId: o.id, voidedAt: null } });
    expect(payments.reduce((s, p) => s + p.amount, 0)).toBe(done.total);
    const cash = payments.find((p) => p.kind === "CASH")!;
    expect([cash.received, cash.change]).toEqual([500000, 275000]);

    // Bàn trống, hóa đơn điện tử chờ gửi, hóa đơn in kèm mở két
    expect(await prisma.orderTable.count({ where: { orderId: o.id, releasedAt: null } })).toBe(0);
    expect(await prisma.eInvoice.findUnique({ where: { orderId: o.id } })).toMatchObject({
      status: "PENDING",
      buyerTaxCode: null,
    });
    const job = await printJob(`print:receipt:${o.id}`);
    expect(job?.openDrawer).toBe(true);
    const lines = texts(job!.doc);
    expect(lines).toContain("Chuyển khoản | 200.000");
    expect(lines).toContain("Tiền mặt | 225.000");
    expect(lines).toContain("Khách đưa | 500.000");
    expect(lines).toContain("Tiền thừa | 275.000");
    expect(lines.some((l) => l.startsWith("TỔNG THANH TOÁN") && l.includes("425.000"))).toBe(true);
    // Hóa đơn in sau khi bàn đã trả vẫn ghi đúng tên bàn; màn "Đã thu đủ" cũng vậy
    const table = await prisma.diningTable.findUniqueOrThrow({ where: { id: o.tableId } });
    expect(lines.some((l) => l.startsWith(`${table.name} · 2 khách`))).toBe(true);
    expect((await getOrder(actor.branchId, o.id)).tables.map((t) => t.name)).toEqual([table.name]);
  });

  it("chặn số tiền sai: vượt số còn phải thu, khách đưa thiếu, chuyển khoản có tiền thừa", async () => {
    const o = await dineIn([{ productId: ids.rice }]);
    await expect(pay(o.id, "BANK", 95001)).rejects.toThrow(/lớn hơn số còn phải thu/);
    await expect(pay(o.id, "CASH", 95001, { received: 100000 })).rejects.toThrow(/lớn hơn/);
    await expect(pay(o.id, "CASH", 95000, { received: 90000 })).rejects.toThrow(/ít hơn/);
    await expect(pay(o.id, "BANK", 50000, { received: 60000 })).rejects.toThrow(/Chỉ tiền mặt/);
    await expect(pay(o.id, "CASH", 0)).rejects.toThrow();
    // "App đối soát" chỉ dùng cho đơn từ app (2.7.2); hình thức ngừng dùng không thu được
    await expect(pay(o.id, "APP", 10000)).rejects.toThrow(/chỉ dùng cho đơn từ app/);
    await prisma.paymentMethod.update({ where: { id: method.CARD }, data: { active: false } });
    await expect(pay(o.id, "CARD", 10000)).rejects.toThrow(/ngừng dùng/);
    await prisma.paymentMethod.update({ where: { id: method.CARD }, data: { active: true } });
    expect((await row(o.id)).paidTotal).toBe(0);
  });

  it("món chưa nhập cân, đơn trống thì không thu được", async () => {
    const empty = await openOrder(actor, {
      type: "DINE_IN",
      tableIds: [freeTable()],
      guestCount: 1,
    });
    await expect(pay(empty.id, "CASH", 1000)).rejects.toThrow(/chưa có món/);
  });

  it("1B.3.15 thẻ: phải chọn máy POS, loại thẻ, mã chuẩn chi; chỉ lưu 4 số cuối, từ chối số thẻ đầy đủ", async () => {
    const o = await dineIn([{ productId: ids.beef }]);
    await expect(
      pay(o.id, "CARD", 165000, { cardType: "Visa", approvalCode: "123456" }),
    ).rejects.toThrow(/máy POS/);
    await expect(
      pay(o.id, "CARD", 165000, { terminal: "POS Vietcombank", approvalCode: "123456" }),
    ).rejects.toThrow(/loại thẻ/);
    await expect(
      pay(o.id, "CARD", 165000, { terminal: "POS Vietcombank", cardType: "Visa" }),
    ).rejects.toThrow(/chuẩn chi/);
    await expect(
      pay(o.id, "CARD", 165000, {
        terminal: "POS Vietcombank",
        cardType: "Visa",
        approvalCode: "123456",
        reference: "4111 1111 1111 1111",
      }),
    ).rejects.toThrow(/số thẻ đầy đủ/);
    await expect(
      pay(o.id, "CARD", 165000, {
        terminal: "POS Vietcombank",
        cardType: "Visa",
        approvalCode: "123456",
        cardLast4: "41111111",
      }),
    ).rejects.toThrow();
    const r = await pay(o.id, "CARD", 165000, {
      terminal: "POS Vietcombank",
      cardType: "Visa",
      approvalCode: "a1b2c3",
      cardLast4: "4242",
    });
    expect(r.completed).toBe(true);
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).toMatchObject({
      kind: "CARD",
      terminal: "POS Vietcombank",
      cardType: "Visa",
      cardLast4: "4242",
      reference: "A1B2C3",
      received: null,
      change: null,
    });
    // Chỉ có thẻ, không có tiền mặt: không mở két
    expect((await printJob(`print:receipt:${o.id}`))?.openDrawer).toBe(false);
  });
});

describe("T1B.10 chống bấm hai lần", () => {
  it("đơn mở trước khi nâng cấp vẫn hiển thị, thu và chốt theo giá đã cộng thuế", async () => {
    try {
      await updateSettings(actor, { "tax.pricesIncludeTax": false });
      const o = await dineIn([{ productId: ids.beef }]);
      const { totals } = await getOrder(actor.branchId, o.id);
      expect(totals.taxAdded).toBeGreaterThan(0);
      await prisma.order.update({ where: { id: o.id }, data: { pricingSnapshot: Prisma.DbNull } });
      await updateSettings(actor, { "tax.pricesIncludeTax": true });
      expect((await getOrder(actor.branchId, o.id)).totals).toEqual(totals);
      const result = await pay(o.id, "CASH", totals.total, { print: false, openDrawer: false });
      expect(result.completed).toBe(true);
      expect((await getOrder(actor.branchId, o.id)).totals).toEqual({
        ...totals,
        paidTotal: totals.total,
      });
    } finally {
      await updateSettings(actor, { "tax.pricesIncludeTax": true });
    }
  });

  it("không xác nhận nhầm đơn, số tiền, người thu hoặc thao tác khi dùng lại mã", async () => {
    const a = await dineIn([{ productId: ids.beef }]);
    const b = await dineIn([{ productId: ids.beef }]);
    const key = `pay-check-${a.id}`;
    const send = (id: string, amount = 165000) =>
      paymentsRoute.POST(
        request(`/api/orders/${id}/payments`, {
          token: cashierToken,
          headers: { "idempotency-key": key },
          body: { amount, methodId: method.CASH, print: false, openDrawer: false },
        }),
        params({ id }),
      );
    // Hai máy đến cùng lúc phải kiểm tra cả nhánh tranh chấp khóa duy nhất.
    const replies = await Promise.all([send(a.id), send(b.id)]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    const [paid, unpaid] = replies[0].ok ? [a.id, b.id] : [b.id, a.id];
    expect((await send(unpaid)).status).toBe(409);
    expect((await send(paid, 100000)).status).toBe(409);
    expect((await send(paid)).status).toBe(200);
    await expect(
      pay(paid, "CASH", 165000, { print: false, openDrawer: false }, key),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(completeOrder(actor, unpaid, null, {}, key)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    // Mã lưu trước khi nâng cấp thiếu nội dung để đối chiếu, không được trả lại kết quả cũ.
    await prisma.idempotencyKey.update({ where: { key }, data: { requestHash: null } });
    expect((await send(paid)).status).toBe(409);
    expect(await row(unpaid)).toMatchObject({ status: "OPEN", paidTotal: 0 });
    expect(await prisma.payment.count({ where: { orderId: { in: [a.id, b.id] } } })).toBe(1);
  });

  it("cùng mã chống trùng chỉ tạo một khoản thu; khác mã mà cùng phiên bản thì bị báo xung đột", async () => {
    const o = await dineIn([{ productId: ids.rice, quantity: 2 }]);
    const v = (await row(o.id)).version;
    const url = `/api/orders/${o.id}/payments`;
    const body = { version: v, methodId: method.CASH, amount: 100000, received: 100000 };
    const send = (key: string) =>
      paymentsRoute.POST(
        request(url, { token: cashierToken, body, headers: { "idempotency-key": key } }),
        params({ id: o.id }),
      );
    const [r1, r2] = await Promise.all([send("pay-dup-key-0001"), send("pay-dup-key-0001")]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const [j1, j2] = (await Promise.all([r1.json(), r2.json()])) as { paymentId: string }[];
    expect(j1.paymentId).toBe(j2.paymentId);
    const r3 = await send("pay-dup-key-0001");
    expect(((await r3.json()) as { paymentId: string }).paymentId).toBe(j1.paymentId);
    expect(await prisma.payment.count({ where: { orderId: o.id } })).toBe(1);

    const r4 = await send("pay-dup-key-0002");
    expect(r4.status).toBe(409);
    expect(((await r4.json()) as { error: { code: string } }).error.code).toBe("VERSION_CONFLICT");
    expect((await row(o.id)).paidTotal).toBe(100000);
  });
});

describe("T1B.12 đơn đã trả đủ không sửa được", () => {
  it("mọi lệnh sửa đơn đều bị từ chối", async () => {
    const o = await dineIn([{ productId: ids.tea, quantity: 2 }]);
    const line = await prisma.orderItem.findFirstOrThrow({ where: { orderId: o.id } });
    await pay(o.id, "CASH", 10000);
    const closed = /đã đóng|đã trả đủ/;
    await expect(addItems(actor, o.id, null, [{ productId: ids.rice }])).rejects.toThrow(closed);
    await expect(updateItem(actor, o.id, null, line.id, { quantity: 5 })).rejects.toThrow(closed);
    await expect(
      setOrderDiscount(actor, o.id, null, { type: "PERCENT", value: 1000, reason: "x" }, null),
    ).rejects.toThrow(closed);
    await expect(cancelOrder(actor, o.id, null, "Khách đi", null)).rejects.toThrow(closed);
    await expect(moveTable(actor, o.id, null, { toTableId: freeTable() })).rejects.toThrow(closed);
    await expect(pay(o.id, "CASH", 1000)).rejects.toThrow(closed);
    await expect(printProvisional(actor, o.id, null)).rejects.toThrow(closed);
    await expect(setOrderCustomer(actor, o.id, null, null)).rejects.toThrow(closed);
    await expect(sendToKitchen(actor, o.id, null)).rejects.toThrow(closed);
    expect((await row(o.id)).total).toBe(10000);
  });
});

describe("thu một phần", () => {
  it("vẫn gọi thêm món được; không cho tổng xuống dưới số đã thu; hủy khoản đã thu cần PIN quản lý", async () => {
    // Tắt tự gửi bếp để món còn sửa được sau khi thu một phần
    await updateSettings(actor, { "order.autoSendOnPayment": false });
    const o = await dineIn([{ productId: ids.beef }, { productId: ids.rice }]);
    const p1 = await pay(o.id, "CASH", 200000);
    await addItems(actor, o.id, null, [{ productId: ids.tea }]);
    expect((await row(o.id)).total).toBe(265000);
    const rice = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: o.id, productId: ids.rice },
    });
    await expect(updateItem(actor, o.id, null, rice.id, { quantity: 0.2 })).rejects.toThrow(
      /thấp hơn/,
    );
    await expect(
      setOrderDiscount(actor, o.id, null, { type: "PERCENT", value: 5000, reason: "x" }, null),
    ).rejects.toThrow(/thấp hơn/);
    await expect(cancelOrder(actor, o.id, null, "Khách đi", null)).rejects.toThrow(/đã thu tiền/);

    // Hủy khoản đã thu: thu ngân không có quyền hoàn tiền nên cần PIN quản lý
    const url = `/api/orders/${o.id}/payments/${p1.paymentId}`;
    const p = params({ id: o.id, paymentId: p1.paymentId });
    const noPin = await voidRoute.DELETE(
      request(url, { method: "DELETE", token: cashierToken, body: { reason: "Bấm nhầm" } }),
      p,
    );
    expect(((await noPin.json()) as { error: { code: string } }).error.code).toBe(
      "APPROVAL_REQUIRED",
    );
    const ok = await voidRoute.DELETE(
      request(url, {
        method: "DELETE",
        token: cashierToken,
        body: { reason: "Bấm nhầm hình thức" },
        headers: { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) },
      }),
      p,
    );
    expect(ok.status).toBe(200);
    expect(await row(o.id)).toMatchObject({ paidTotal: 0, paymentStatus: "UNPAID" });
    const voided = await prisma.payment.findUniqueOrThrow({ where: { id: p1.paymentId } });
    expect(voided.voidedAt).not.toBeNull();
    expect(voided.voidApprovedBy).toBe(await userId("hoa"));
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "payment.void", entityId: o.id },
    });
    expect(log.approvedById).toBe(await userId("hoa"));
    // Giờ thì giảm được
    await updateItem(actor, o.id, null, rice.id, { quantity: 0.2 });
    await updateSettings(actor, { "order.autoSendOnPayment": true });
  });

  it("tắt tự gửi bếp khi thanh toán: còn món chưa gửi thì không cho thu đủ", async () => {
    await updateSettings(actor, { "order.autoSendOnPayment": false });
    try {
      const o = await dineIn([{ productId: ids.rice }]);
      await pay(o.id, "CASH", 50000);
      await expect(pay(o.id, "CASH", 45000)).rejects.toThrow(/chưa gửi bếp/);
      await sendToKitchen(actor, o.id, null);
      expect((await pay(o.id, "CASH", 45000)).completed).toBe(true);
    } finally {
      await updateSettings(actor, { "order.autoSendOnPayment": true });
    }
  });

  it("đơn 0 đồng hoàn tất bằng nút Hoàn tất, không cần khoản thu", async () => {
    const o = await dineIn([{ productId: ids.tea }]);
    await setOrderDiscount(
      actor,
      o.id,
      null,
      { type: "PERCENT", value: 10000, reason: "Mời khách" },
      null,
    );
    expect((await row(o.id)).total).toBe(0);
    await expect(pay(o.id, "CASH", 1000)).rejects.toThrow(/đã thu đủ/);
    const r = await completeOrder(actor, o.id, null, { print: false });
    expect(r.completed).toBe(true);
    expect(await row(o.id)).toMatchObject({ status: "COMPLETED", paymentStatus: "PAID" });
  });
});

describe("1B.3.2 in tạm tính", () => {
  it("VietQR và lệnh in cùng trừ cọc đúng một lần dù thu nhiều đợt", async () => {
    const customer = await createCustomer(actor, { name: "Khách đặt bàn QR", phone: "0909981205" });
    const booking = (data: unknown) => book(actor, bookingSchema.parse(data), null);
    const b = await booking({
      action: "book",
      tableId: freeTable(),
      customerId: customer.id,
      startAt: new Date().toISOString(),
      duration: 45,
      guests: 2,
      deposit: 20000,
      items: [{ productId: ids.rice, quantity: 1 }],
    });
    const id = (await booking({ action: "arrive", id: b.id })).orderId!;
    async function checkBill(expected: number) {
      const { count } = await printProvisional(actor, id, null);
      const job = await printJob(`print:provisional:${id}:${count}`);
      const lines = texts(job!.doc);
      expect(lines).toContain("Đã đặt cọc | 20.000");
      expect(lines).toContain("CÒN PHẢI TRẢ | " + expected.toLocaleString("vi-VN") + "đ");
      const qr = job!.doc.blocks.find((b) => b.type === "qr" && b.data.startsWith("000201"));
      if (qr?.type !== "qr") throw Error("Thiếu VietQR");
      expect(parseVietQr(qr.data)).toMatchObject({ amount: expected, crcOk: true });
      const floor = await getFloor(actor.branchId);
      expect(floor.orders.find((o) => o.id === id)?.amountDue).toBe(expected);
    }
    await checkBill(75000);
    expect((await row(id)).paidTotal).toBe(0);
    await pay(id, "CASH", 25000);
    await checkBill(50000);
    await pay(id, "BANK", 50000, { print: true });
    const receipt = texts((await printJob(`print:receipt:${id}`))!.doc);
    expect(receipt).toEqual(
      expect.arrayContaining([
        "TỔNG HÓA ĐƠN | 95.000",
        "Đã đặt cọc | 20.000",
        "CÒN PHẢI TRẢ | 75.000đ",
        "Tiền mặt | 25.000",
        "Chuyển khoản | 50.000",
        "ĐÃ THANH TOÁN ĐỦ",
      ]),
    );
  });

  it("tự gửi bếp, đếm số lần in, bàn hiện đã in tạm tính, kèm mã VietQR đúng số còn phải thu", async () => {
    const o = await dineIn([{ productId: ids.beef }, { productId: ids.tea, quantity: 3 }]);
    await pay(o.id, "CASH", 30000);
    const r1 = await printProvisional(actor, o.id, null);
    expect(r1.count).toBe(1);
    expect(await prisma.orderItem.count({ where: { orderId: o.id, status: "DRAFT" } })).toBe(0);
    const floor = await getFloor(actor.branchId);
    expect(floor.orders.find((x) => x.id === o.id)?.provisional).toBe(true);

    const job = await printJob(`print:provisional:${o.id}:1`);
    expect(texts(job!.doc)).toEqual(
      expect.arrayContaining([
        "TỔNG TẠM TÍNH | 180.000",
        "Đã thanh toán | 30.000",
        "CÒN PHẢI TRẢ | 150.000đ",
      ]),
    );
    const qr = job!.doc.blocks.find((b) => b.type === "qr") as { data: string } | undefined;
    expect(qr).toBeTruthy();
    const decoded = parseVietQr(qr!.data);
    expect(decoded).toMatchObject({
      bin: BANK.bankBin,
      accountNo: BANK.accountNo,
      amount: 180000 - 30000,
      crcOk: true,
    });
    expect(decoded.content).toBe((await row(o.id)).code.replace(/[^A-Z0-9]/g, ""));

    const r2 = await printProvisional(actor, o.id, null);
    expect(r2.count).toBe(2);
    expect(texts((await printJob(`print:provisional:${o.id}:2`))!.doc)).toContain("(In lần 2)");
    expect((await row(o.id)).provisionalCount).toBe(2);
  });

  it("chưa cài tài khoản nhận chuyển khoản thì tạm tính không có mã QR", async () => {
    await updatePaymentMethod(actor, method.BANK, {
      name: "Chuyển khoản",
      active: true,
      config: null,
    });
    try {
      const o = await dineIn([{ productId: ids.rice }]);
      await printProvisional(actor, o.id, null);
      const job = await printJob(`print:provisional:${o.id}:1`);
      expect(job!.doc.blocks.some((b) => b.type === "qr")).toBe(false);
    } finally {
      await updatePaymentMethod(actor, method.BANK, {
        name: "Chuyển khoản",
        active: true,
        config: BANK,
      });
    }
  });
});

describe("1B.3.8, 1B.3.9 khách hàng, hóa đơn công ty", () => {
  it("nhiều máy gắn cùng một khách vào các đơn khác nhau cùng lúc thì đều được", async () => {
    const c = await createCustomer(actor, { name: "Khách quen", phone: "0903111222" });
    const opened = [];
    for (let i = 0; i < 8; i++) opened.push(await openOrder(actor, { type: "TAKEAWAY" }));
    for (const customerId of [c.id, null, c.id])
      await Promise.all(opened.map((o) => setOrderCustomer(actor, o.id, null, customerId)));
    expect(await prisma.order.count({ where: { customerId: c.id } })).toBe(8);
    for (const o of opened) await cancelOrder(actor, o.id, null, "Thử khách", null);
  });

  it("hai giao dịch khóa chéo nhau thì tự chạy lại, không báo lỗi ra ngoài", async () => {
    const a = await createCustomer(actor, { name: "Khóa A", phone: "0903111333" });
    const b = await createCustomer(actor, { name: "Khóa B", phone: "0903111444" });
    let runs = 0;
    let ready = 0;
    let go = () => {};
    const both = new Promise<void>((r) => (go = r));
    const cross = (first: string, second: string) =>
      transaction(async (tx) => {
        runs += 1;
        const write = (id: string) =>
          tx.customer.update({ where: { id }, data: { updatedAt: new Date() } });
        await write(first);
        if (++ready === 2) go();
        await both; // cả hai đã giữ dòng của mình rồi mới xin dòng của nhau
        await write(second);
      });
    await Promise.all([cross(a.id, b.id), cross(b.id, a.id)]);
    expect(runs).toBe(3);
  });

  it("thêm khách, tìm theo một phần số điện thoại, gắn vào đơn; số trùng bị báo", async () => {
    const c = await createCustomer(actor, { name: "Anh Tuấn", phone: "+84 903 456 789" });
    expect(c.phone).toBe("0903456789");
    await expect(
      createCustomer(actor, { name: "Người khác", phone: "0903456789" }),
    ).rejects.toThrow(/đã có/);
    await expect(createCustomer(actor, { name: "Sai số", phone: "12345" })).rejects.toThrow();
    expect((await searchCustomers(actor.branchId, "456789")).map((x) => x.id)).toContain(c.id);
    expect((await searchCustomers(actor.branchId, "anh tuan")).map((x) => x.id)).toContain(c.id);

    const o = await dineIn([{ productId: ids.beef }]);
    await setOrderCustomer(actor, o.id, null, c.id);
    expect((await getOrder(actor.branchId, o.id)).customer).toMatchObject({ name: "Anh Tuấn" });

    // Hóa đơn công ty: mã số thuế sai bị từ chối; đúng thì lưu vào hóa đơn điện tử chờ gửi
    await expect(
      pay(o.id, "CASH", 165000, { buyer: { taxCode: "12345", company: "Công ty A" } }),
    ).rejects.toThrow(/Mã số thuế/);
    await pay(o.id, "CASH", 165000, {
      buyer: {
        taxCode: "0312345678",
        company: "Công ty TNHH Thực phẩm An Bình",
        address: "12 Lê Lợi, Quận 1",
        email: "ketoan@anbinh.vn",
      },
    });
    expect(await prisma.eInvoice.findUnique({ where: { orderId: o.id } })).toMatchObject({
      status: "PENDING",
      buyerTaxCode: "0312345678",
      buyerCompany: "Công ty TNHH Thực phẩm An Bình",
      buyerEmail: "ketoan@anbinh.vn",
    });
    const lines = texts((await printJob(`print:receipt:${o.id}`))!.doc);
    expect(lines).toContain("Đơn vị: Công ty TNHH Thực phẩm An Bình");
    expect(lines).toContain("MST người mua: 0312345678");

    // In lại hóa đơn có chữ IN LẠI
    await reprintReceipt(actor, o.id);
    const reprint = await prisma.outboxJob.findFirstOrThrow({
      where: { dedupeKey: { startsWith: `print:receipt:${o.id}:` } },
    });
    const doc = (reprint.payload as unknown as { doc: PrintDoc }).doc;
    expect(texts(doc)).toContain("(IN LẠI)");
  });
});

describe("luồng bán hàng", () => {
  it("T1B.16 một bữa tại bàn trọn vẹn, trả nửa tiền mặt nửa chuyển khoản", async () => {
    const o = await dineIn([
      { productId: ids.beef, quantity: 2 },
      { productId: ids.tea, quantity: 4 },
    ]);
    await sendToKitchen(actor, o.id, null);
    await addItems(actor, o.id, null, [{ productId: ids.rice }]);
    await printProvisional(actor, o.id, null);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.totals.total).toBe(445000);
    await pay(o.id, "CASH", 222500, { received: 250000 });
    const r = await pay(o.id, "BANK", 222500);
    expect(r.completed).toBe(true);
    const floor = await getFloor(actor.branchId);
    expect(floor.orders.some((x) => x.id === o.id)).toBe(false);
    expect(floor.tables.find((t) => t.id === o.tableId)?.orderIds).toEqual([]);
    const after = await getOrder(actor.branchId, o.id);
    expect(after.payments.map((p) => [p.label, p.amount])).toEqual([
      ["Tiền mặt", 222500],
      ["Chuyển khoản", 222500],
    ]);
    expect(after.items.every((i) => i.status !== "DRAFT")).toBe(true);
  });

  it("T1B.17 đơn mang về trả trước: bếp nhận phiếu sau khi thu tiền, hóa đơn có số thứ tự", async () => {
    const o = await openOrder(actor, { type: "TAKEAWAY", guestCount: 1 });
    await addItems(actor, o.id, null, [{ productId: ids.rice, quantity: 2 }]);
    expect(await prisma.kitchenTicket.count({ where: { orderId: o.id } })).toBe(0);
    const r = await pay(o.id, "CASH", 190000, { received: 200000 });
    expect(r).toMatchObject({ completed: true, change: 10000 });
    expect(r.ticketIds.length).toBeGreaterThan(0);
    expect(await prisma.kitchenTicket.count({ where: { orderId: o.id, kind: "ORDER" } })).toBe(1);
    const order = await row(o.id);
    expect(order.queueNumber).not.toBeNull();
    const lines = texts((await printJob(`print:receipt:${o.id}`))!.doc);
    expect(lines.some((l) => l.includes(`Mang về · Số ${order.queueNumber}`))).toBe(true);
  });

  it("T1B.18 chia một bàn thành hai hóa đơn, trả riêng từng cái", async () => {
    const o = await dineIn([{ productId: ids.beef }, { productId: ids.rice, quantity: 2 }]);
    await sendToKitchen(actor, o.id, null);
    const rice = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: o.id, productId: ids.rice },
    });
    const split = await splitOrder(actor, o.id, null, {
      lines: [{ itemId: rice.id, quantity: 2 }],
      target: { kind: "bill" },
      guests: 1,
    });
    const [a, b] = [await row(o.id), await row(split.targetOrderId)];
    expect(a.total + b.total).toBe(165000 + 190000);
    await pay(a.id, "CARD", a.total, {
      terminal: "POS Techcombank",
      cardType: "Mastercard",
      approvalCode: "778899",
    });
    expect((await row(a.id)).status).toBe("COMPLETED");
    // Hóa đơn còn lại vẫn mở trên cùng bàn đến khi trả
    expect(
      await prisma.orderTable.count({ where: { orderId: b.id, releasedAt: null } }),
    ).toBeGreaterThan(0);
    await pay(b.id, "BANK", b.total);
    expect((await row(b.id)).status).toBe("COMPLETED");
    expect(await prisma.orderTable.count({ where: { tableId: o.tableId, releasedAt: null } })).toBe(
      0,
    );
  });

  it("1B.3.7 chia đều 3 người, mỗi người trả một hình thức, ghi người thứ mấy", async () => {
    const o = await dineIn([
      { productId: ids.beef },
      { productId: ids.rice },
      { productId: ids.tea },
    ]);
    const total = (await row(o.id)).total;
    const shares = splitShares(total, 3);
    expect(shares).toEqual([89000, 89000, 87000]);
    await pay(o.id, "CASH", shares[0], { received: 100000, split: { index: 1, count: 3 } });
    await pay(o.id, "BANK", shares[1], { split: { index: 2, count: 3 } });
    const last = await pay(o.id, "CARD", shares[2], {
      terminal: "POS Vietcombank",
      cardType: "Napas",
      approvalCode: "001122",
      split: { index: 3, count: 3 },
    });
    expect(last.completed).toBe(true);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.payments.map((p) => [p.splitIndex, p.splitCount])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });
});
