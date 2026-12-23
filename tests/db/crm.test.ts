import { beforeAll, afterAll, afterEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { createCategory } from "@/modules/menu/categories";
import { saveProduct } from "@/modules/menu/products";
import { openOrder, addItems, chooseBenefits, cancelOrder } from "@/modules/orders/orders";
import { splitOrder } from "@/modules/orders/table-ops";
import { getOrder } from "@/modules/orders/queries";
import { setOrderDiscount } from "@/modules/orders/discounts";
import { deletePriceList, savePriceList, savePriceItems } from "@/modules/price-lists/price-lists";
import {
  collectPayment,
  completeOrder,
  receiptDoc,
  voidPayment,
} from "@/modules/payments/payments";
import { billDataFromView } from "@/modules/orders/bill";
import { billDoc } from "@/modules/printing/docs";
import { getTemplateOptions, storeInfo } from "@/modules/printing/template-service";
import { applyCredit, receiveCredit } from "@/modules/guest/credit";
import { transferContent } from "@/modules/payments/vietqr";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { createCustomer, setOrderCustomer } from "@/modules/payments/customers";
import { adjust, cashMovement, accountInfo } from "@/modules/crm/accounts";
import { book, bookingSchema } from "@/modules/crm/reservations";
import { managePromo, campaignSchema } from "@/modules/crm/promotions";
import { choiceSchema } from "@/modules/crm/discounts";
import { detail, saveSetup, setupSchema, member } from "@/modules/crm/profiles";
import { overview, campaigns } from "@/modules/crm/reports";
import { workbook, importExcel } from "@/modules/crm/excel";
import { createRefund } from "@/modules/refunds/refunds";
import { ensureSeed, userId, ensureOpenShift } from "./helpers";
import type { AuditActor } from "@/modules/audit/audit";
let actor: AuditActor,
  branchId: string,
  productId: string,
  cash: string,
  tableId: string,
  customerId: string;
const view = (id: string) => getOrder(branchId, id);
const paid = (id: string, amount: number) =>
  collectPayment(actor, id, null, { methodId: cash, amount, print: false, openDrawer: false });
const pay = (
  id: string,
  amount: number,
  kind: "POINTS" | "PREPAID" | "DEBT" | "DEPOSIT",
  cardId?: string,
) =>
  collectPayment(actor, id, null, {
    crm: { kind, cardId },
    amount,
    print: false,
    openDrawer: false,
  });
const account = () => accountInfo(branchId, customerId);
const noPrint = { print: false, openDrawer: false };
const billLines = (doc: Awaited<ReturnType<typeof receiptDoc>>) =>
  doc.blocks.flatMap((b) =>
    b.type === "text" ? [b.text] : b.type === "row" ? [`${b.left} | ${b.right}`] : [],
  );
async function provisional(id: string) {
  return billDoc(
    "PROVISIONAL",
    billDataFromView(await view(id)),
    await getTemplateOptions(branchId, "PROVISIONAL"),
    await storeInfo(branchId),
  );
}
const setup = (cmd: unknown) => saveSetup(actor, setupSchema.parse(cmd));
const program = (cmd: unknown) => managePromo(actor, campaignSchema.parse(cmd));
const booking = (cmd: unknown) => book(actor, bookingSchema.parse(cmd), null);
const choose = async (id: string, code: string) =>
  chooseBenefits(actor, id, (await view(id)).version, choiceSchema.parse({ code }));
async function sale(n = 1, guest = false) {
  const { id } = await openOrder(actor, { type: "TAKEAWAY" });
  if (!guest) await setOrderCustomer(actor, id, null, customerId);
  await addItems(actor, id, null, [{ productId, quantity: n }]);
  return id;
}
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  actor = { branchId, userId: await userId("minh"), userName: "Chủ quán" };
  await ensureOpenShift(actor);
  const station = await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } });
  const category = await createCategory(actor, {
    name: "CRM món",
    active: true,
    stationId: station.id,
  });
  productId = (
    await saveProduct(actor, null, {
      name: "CRM cơm",
      categoryId: category.id,
      price: 100000,
      unit: "phần",
      kind: "NORMAL",
      taxRate: "DEFAULT",
      active: true,
    } as never)
  ).id;
  const area = await saveArea(actor, null, { name: "CRM khu", active: true });
  await bulkCreateTables(actor, { areaId: area.id, prefix: "CRM", start: 1, count: 2, seats: 4 });
  tableId = (await prisma.diningTable.findFirstOrThrow({ where: { areaId: area.id } })).id;
  cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  customerId = (await createCustomer(actor, { name: "Thử CRM", phone: "0909900001" })).id;
  await setup({ action: "policy", data: { enabled: true, minPoints: 1 } });
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  if (!actor) return;
  await prisma.promotion.updateMany({ where: { branchId }, data: { active: false } });
  await prisma.customerTier.deleteMany({ where: { branchId } });
  await prisma.crmPolicy.deleteMany({ where: { branchId } });
});
it("T3.1 cộng và hoàn theo sổ, không dùng cấu hình mới cho đơn cũ", async () => {
  const id = await sale();
  await paid(id, 100000);
  expect((await account()).points).toBe(10);
  await setup({
    action: "policy",
    data: { enabled: true, earnEvery: 25000, minPoints: 1 },
  });
  await createRefund(actor, null, {
    orderId: id,
    lines: [{ id: (await view(id)).items[0].id, quantity: 1 }],
    methodId: cash,
    reason: "Trả món",
    print: false,
  });
  expect((await account()).points).toBe(0);
});
it("T3.2 hai máy thu cùng điểm, điều chỉnh có lý do và chống trùng", async () => {
  const input = { customerId, kind: "POINTS" as const, amount: 10, reason: "Tặng khách" };
  await adjust(actor, input, "crm-bonus-1");
  await adjust(actor, input, "crm-bonus-1");
  const orders = [await sale(), await sale()];
  const results = await Promise.allSettled(orders.map((o) => pay(o, 10000, "POINTS")));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await account()).points).toBe(0);
});
it("T3.3 lên hạng đúng ngưỡng và nhóm tự động", async () => {
  await setup({ action: "tier", data: { name: "VIP", threshold: 100000, discountBp: 500 } });
  await setup({ action: "group", data: { name: "Chi từ 100k", conditions: { spend: 100000 } } });
  const id = await sale();
  expect((await view(id)).totals.total).toBe(100000);
  await paid(id, 100000);
  const c = await member(prisma, branchId, customerId);
  expect(c.tier?.name).toBe("VIP");
  expect(c.groupIds.length).toBeGreaterThan(0);
  expect((await view(await sale())).totals.total).toBe(95000);
  await prisma.customerTier.deleteMany({ where: { branchId } });
});
it("T3.6 ngân sách chỉ cho một máy, T3.7 từ chối mã sai, hết hạn và đã dùng", async () => {
  const p = await program({
    action: "promo",
    data: { name: "Mã CRM", budget: 10000, coded: true, rule: { kind: "ORDER", value: 10 } },
    codes: { manual: ["CODE-A", "CODE-B"] },
  });
  const a = await sale(),
    b = await sale();
  await expect(choose(a, "WRONG")).rejects.toThrow(/không tồn tại/);
  await choose(a, "CODE-A");
  await choose(b, "CODE-B");
  await paid(a, 90000);
  await expect(paid(b, 90000)).rejects.toThrow(/ngân sách/);
  await expect(choose(b, "CODE-A")).rejects.toThrow(/đã sử dụng/);
  expect((await campaigns(branchId)).programs.find((x) => x.id === p.id)?.invoices.length).toBe(1);
  await program({
    action: "promo",
    data: { name: "Cũ", coded: true, rule: { kind: "ORDER", value: 10, to: "2020-01-01" } },
    codes: { manual: ["OLD"] },
  });
  const c = await sale();
  await expect(choose(c, "OLD")).rejects.toThrow(/kết thúc/);
  await program({
    action: "promo",
    data: { name: "Tại bàn", coded: true, rule: { kind: "ORDER", value: 10, channel: "DINE_IN" } },
    codes: { manual: ["DINE10"] },
  });
  await expect(choose(c, "DINE10")).rejects.toThrow(/kênh bán/);
});
it("T3.8 tách tự tính lại, T3.9 hoàn theo giá đã giảm", async () => {
  const p = await program({
    action: "promo",
    data: { name: "Đủ 200k", rule: { kind: "VALUE", threshold: 200000, value: 20 } },
  });
  const id = await sale(2);
  const o = await view(id);
  expect(o.totals.total).toBe(160000);
  const split = await splitOrder(actor, id, null, {
    lines: [{ itemId: o.items[0].id, quantity: 1 }],
    target: { kind: "bill" },
  });
  for (const s of [id, split.targetOrderId]) expect((await view(s)).totals.total).toBe(100000);
  const orderId = await sale(2);
  await paid(orderId, 160000);
  const refund = await createRefund(actor, null, {
    orderId,
    lines: [{ id: (await view(orderId)).items[0].id, quantity: 1 }],
    methodId: cash,
    reason: "Hoàn",
    print: false,
  });
  expect(refund.amount).toBe(80000);
  await program({ action: "toggle", id: p.id, active: false });
});
async function enableDebt() {
  vi.stubEnv("POS_CUSTOMER_DEBT_ENABLED", "true");
  await setup({
    action: "policy",
    data: { enabled: true, earnEvery: 25000, minPoints: 1, debtEnabled: true },
  });
  await setup({
    action: "customer",
    id: customerId,
    data: { name: "Thử CRM", phone: "0909900001", debtLimit: 50000 },
  });
}
it("T3.10 hạn mức nợ và thu nợ có phiếu", async () => {
  await enableDebt();
  const id = await sale();
  await expect(pay(id, 60000, "DEBT")).rejects.toThrow(/hạn mức/);
  await pay(id, 40000, "DEBT");
  await paid(id, 60000);
  const row = await cashMovement(
    actor,
    { kind: "REPAY", customerId, amount: 30000, code: "" },
    null,
  );
  expect(row.code).toMatch(/^PT-/);
  expect((await account()).debt).toBe(10000);
});
it("T3.11 bán và nạp không tăng doanh thu, trừ đúng thẻ", async () => {
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "true");
  const sales = (await overview(branchId)).stats.sales;
  for (const kind of ["SELL", "TOPUP"] as const)
    await cashMovement(actor, { kind, customerId, amount: 60000, code: "VIP1" }, null);
  expect((await overview(branchId)).stats.sales).toBe(sales);
  const id = await sale(),
    card = (await account()).cards[0];
  await pay(id, 100000, "PREPAID", card.id);
  expect((await account()).cards[0].balance).toBe(20000);
  expect((await overview(branchId)).stats.sales).toBe(sales + 100000);
});
it("Tắt công nợ và thẻ không tạo phiếu hay khoản thu mới, vẫn đảo được giao dịch cũ", async () => {
  await enableDebt();
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "true");
  const code = "VIP-OFF";
  await cashMovement(actor, { customerId, kind: "SELL", code, amount: 50000 }, null);
  const initial = await account();
  const card = initial.cards.find((c) => c.code === code)!;
  const id = await sale();
  await pay(id, 5000, "DEBT");
  await pay(id, 5000, "PREPAID", card.id);
  const previous = (await view(id)).payments;
  const vouchers = await prisma.cashTransaction.count({ where: { branchId } });
  vi.stubEnv("POS_CUSTOMER_DEBT_ENABLED", "false");
  expect((await account()).cards.find((c) => c.code === code)?.balance).toBe(45000);
  await expect(pay(id, 5000, "DEBT")).rejects.toThrow(/công nợ khách hàng đang tắt/);
  await expect(
    cashMovement(actor, { customerId, kind: "REPAY", amount: 1000, code: "" }, null),
  ).rejects.toThrow(/đang tắt/);
  await expect(
    adjust(actor, { customerId, kind: "DEBT", amount: 1000, reason: "Thử" }, null),
  ).rejects.toThrow(/đang tắt/);
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "false");
  for (const kind of ["SELL", "TOPUP"] as const)
    await expect(
      cashMovement(actor, { customerId, kind, amount: 1000, code }, null),
    ).rejects.toThrow(/thẻ trả trước đang tắt/);
  await expect(pay(id, 5000, "PREPAID", card.id)).rejects.toThrow(/thẻ trả trước đang tắt/);
  expect(await account()).toMatchObject({
    debt: 0,
    limit: 0,
    cards: [],
    policy: { debtEnabled: false },
  });
  expect((await view(id)).payments).toEqual(previous);
  expect(await prisma.cashTransaction.count({ where: { branchId } })).toBe(vouchers);
  await setup({
    action: "customer",
    id: customerId,
    data: { name: "Thử CRM", phone: "0909900001", debtLimit: 0 },
  });
  await setup({ action: "policy", data: { ...initial.policy, debtEnabled: false } });
  const old = await detail(branchId, customerId);
  expect(old.customer).toMatchObject({ debt: initial.debt + 5000, debtLimit: 50000 });
  expect(old.cards.find((c) => c.id === card.id)?.balance).toBe(45000);
  for (const entry of previous) await voidPayment(actor, id, entry.id, null, "Đổi hình thức", null);
  await paid(id, 100000);
  vi.stubEnv("POS_CUSTOMER_DEBT_ENABLED", "true");
  expect(await account()).toMatchObject({
    debt: initial.debt,
    limit: 50000,
    cards: [],
    policy: { debtEnabled: true },
  });
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "true");
  expect((await account()).cards.find((c) => c.id === card.id)?.balance).toBe(50000);
});
it("T3.12 chống trùng lịch khi đặt đồng thời và hoàn cọc, giữ một phần", async () => {
  // Báo cáo cộng cả các phiếu hủy đã có trong chi nhánh.
  const keptBefore = (await overview(branchId)).stats.kept;
  const input = {
    action: "book",
    customerId,
    tableId,
    startAt: new Date(Date.now() + 36e5).toISOString(),
    duration: 90,
    guests: 2,
    deposit: 50000,
  };
  const results = await Promise.allSettled([booking(input), booking(input)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const b = await prisma.reservation.findFirstOrThrow({ where: { customerId, status: "BOOKED" } });
  await booking({ action: "cancel", id: b.id, keep: 10000, reason: "Khách hủy" });
  const rows = await prisma.reservationDeposit.findMany({ where: { reservationId: b.id } });
  expect(rows.find((r) => r.kind === "RETURN")?.amount).toBe(-40000);
  expect(rows.filter((r) => r.kind === "KEEP").map((r) => r.amount)).toEqual([10000]);
  expect((await overview(branchId)).stats.kept - keptBefore).toBe(10000);
});
it("T3.13 đặt có cọc, nhận món nháp, áp mã, điểm và thu số còn lại", async () => {
  const b = await booking({
    action: "book",
    customerId,
    tableId,
    startAt: new Date().toISOString(),
    duration: 60,
    guests: 2,
    deposit: 20000,
    items: [{ productId, quantity: 1 }],
  });
  const { orderId } = await booking({ action: "arrive", id: b.id });
  const id = orderId!;
  expect((await view(id)).items[0].status).toBe("DRAFT");
  await program({
    action: "promo",
    data: { name: "Thử mã", coded: true, rule: { kind: "ORDER", value: 10 } },
    codes: { manual: ["SALE10"] },
  });
  await choose(id, "SALE10");
  await adjust(actor, { customerId, amount: 10, kind: "POINTS", reason: "Thử" }, null);
  expect((await view(id)).depositInfo.due).toBe(70000);
  expect(billLines(await provisional(id))).toEqual(
    expect.arrayContaining(["Đã đặt cọc | 20.000", "CÒN PHẢI TRẢ | 70.000đ"]),
  );
  await expect(paid(id, 71000)).rejects.toThrow(/70.000/);
  await expect(pay(id, 10000, "DEPOSIT")).rejects.toThrow(/cọc/);
  await expect(completeOrder(actor, id, null, noPrint)).rejects.toThrow(/70.000/);
  expect((await view(id)).payments).toHaveLength(0);
  await pay(id, 10000, "POINTS");
  const partial = await view(id);
  expect(partial.deposit).toBe(0);
  expect(partial.totals.paidTotal).toBe(30000);
  expect(partial.depositInfo).toMatchObject({ applied: 20000, paidOther: 10000, due: 60000 });
  expect(billLines(await provisional(id))).toEqual(
    expect.arrayContaining([
      "Đã đặt cọc | 20.000",
      "Đã trả thêm | 10.000",
      "CÒN PHẢI TRẢ | 60.000đ",
    ]),
  );
  await paid(id, 60000);
  const o = await view(id);
  expect(o.totals.total).toBe(90000);
  expect(o.totals.paidTotal).toBe(90000);
  expect(o.status).toBe("COMPLETED");
  expect(o.payments.filter((p) => p.kind === "DEPOSIT")).toHaveLength(1);
  for (const reprint of [false, true]) {
    const lines = billLines(await receiptDoc(branchId, id, reprint));
    expect(lines).toEqual(
      expect.arrayContaining([
        "TỔNG HÓA ĐƠN | 90.000",
        "Đã đặt cọc | 20.000",
        "CÒN PHẢI TRẢ | 70.000đ",
        "Tiền mặt | 60.000",
        "ĐÃ THANH TOÁN ĐỦ",
      ]),
    );
    expect(lines.filter((l) => l.includes("20.000"))).toHaveLength(1);
  }
});

async function withDeposit(deposit: number, extra = 0) {
  const b = await booking({
    action: "book",
    customerId,
    tableId,
    startAt: new Date().toISOString(),
    duration: 60,
    guests: 2,
    deposit,
    items: [{ productId, quantity: 1 }],
  });
  if (extra) await booking({ action: "deposit", id: b.id, method: "CASH", amount: extra });
  const { orderId } = await booking({ action: "arrive", id: b.id });
  return orderId!;
}

it("Cộng các lần đặt cọc vừa đủ, hoàn tất hai lần cùng mã chỉ trừ một lần", async () => {
  const id = await withDeposit(75000, 25000);
  const o = await view(id);
  expect(o.depositInfo).toMatchObject({ received: 100000, due: 0, excess: 0 });
  await expect(paid(id, 1)).rejects.toThrow(/thu đủ/);
  for (let i = 0; i < 2; i++)
    await completeOrder(actor, id, o.version, noPrint, "complete-deposit-" + id);
  const done = await view(id);
  expect(done.status).toBe("COMPLETED");
  expect(done.totals.paidTotal).toBe(100000);
  expect(done.payments).toMatchObject([{ kind: "DEPOSIT", amount: 100000 }]);
  expect(billLines(await receiptDoc(branchId, id, false))).toContain("CÒN PHẢI TRẢ | 0đ");
});

it("Hủy khoản thu cuối gỡ phân bổ cọc, chia đều lại chỉ thu trên phần còn thiếu", async () => {
  const id = await withDeposit(20000);
  const p = await paid(id, 10000);
  expect(p.remaining).toBe(70000);
  const d = (await view(id)).payments.find((x) => x.kind === "DEPOSIT")!;
  await expect(voidPayment(actor, id, d.id, null, "Nhầm", null)).rejects.toThrow(/khoản thu thêm/);
  await voidPayment(actor, id, p.paymentId, null, "Nhập nhầm", null);
  const reset = await view(id);
  expect(reset.totals.paidTotal).toBe(0);
  expect(reset.depositInfo).toMatchObject({ received: 20000, pending: 20000, due: 80000 });
  expect(reset.payments).toHaveLength(0);
  for (const index of [1, 2]) {
    const result = await collectPayment(actor, id, null, {
      methodId: cash,
      amount: 40000,
      split: { index, count: 2 },
      ...noPrint,
    });
    expect(result.remaining).toBe(index === 1 ? 40000 : 0);
  }
  const done = await view(id);
  expect(done.status).toBe("COMPLETED");
  expect(done.payments.filter((p) => p.kind === "DEPOSIT")).toHaveLength(1);
});

it("Báo có chuyển khoản chỉ khớp số còn lại sau cọc và tự trừ cọc khi xác nhận", async () => {
  const id = await withDeposit(30000);
  const o = await view(id);
  const receive = (amount: number) =>
    receiveCredit(branchId, {
      reference: id + "-" + amount,
      memo: transferContent(o.code),
      amount,
      direction: "IN",
      currency: "VND",
    });
  expect((await receive(100000)).status).toBe("UNMATCHED");
  const credit = await receive(70000);
  expect(credit.orderId).toBe(id);
  if (credit.status !== "PAID") await applyCredit(actor, credit.id, id);
  const done = await view(id);
  expect(done.status).toBe("COMPLETED");
  expect(done.payments).toHaveLength(2);
  expect(done.payments).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "DEPOSIT", amount: 30000 }),
      expect.objectContaining({ kind: "BANK", amount: 70000 }),
    ]),
  );
});
it("Excel chặn nhập lại khách trùng số điện thoại", async () => {
  await expect(
    importExcel(actor, await workbook([{ id: branchId, name: "Quán" }])),
  ).rejects.toThrow(/đã có/);
});

it("T3.12 nhận nhầm bàn rồi hủy đơn vẫn còn phiếu và tiền cọc", async () => {
  const b = await booking({
    action: "book",
    customerId,
    tableId,
    startAt: new Date().toISOString(),
    duration: 60,
    guests: 2,
    deposit: 45000,
    method: "BANK",
  });
  const { orderId } = await booking({ action: "arrive", id: b.id });
  await cancelOrder(actor, orderId!, null, "Nhận nhầm bàn", null);
  const slot = await prisma.reservation.findUniqueOrThrow({
    where: { id: b.id },
    include: { deposits: true },
  });
  expect(slot).toMatchObject({ status: "BOOKED", orderId: null });
  expect(slot.deposits.map((d) => d.amount)).toEqual([45000]);
  await booking({ action: "cancel", id: b.id, keep: 0, reason: "Hoàn cho khách" });
});
it("T3.4 thêm đúng số phần quà còn thiếu, không tăng tiền và không nhân đôi quà", async () => {
  const p = await program({
    action: "promo",
    data: {
      name: "Mua 2 tặng 1",
      rule: { kind: "BUY", buy: 2, gifts: [productId], products: [productId], value: 100 },
    },
  });
  const id = await sale(2);
  const choice = choiceSchema.parse({ gift: productId, selected: [p.id] });
  const add = async () => chooseBenefits(actor, id, (await view(id)).version, choice, p.id);
  await add();
  const o = await view(id);
  // Hai phần mua và một phần tặng cùng món được gộp ở dòng nháp (1A.4.4).
  expect(o.items.reduce((sum, line) => sum + line.quantity, 0)).toBe(3);
  expect(o.totals.total).toBe(200000);
  expect(o.benefits?.total).toBe(100000);
  await expect(add()).rejects.toThrow(/món tặng/);
  expect((await view(id)).items).toEqual(o.items);
  await program({ action: "toggle", id: p.id, active: false });
});

it("3.1.4 chỉ áp giá riêng cho khách thuộc nhóm và giữ giá món đã gọi", async () => {
  const { groupIds } = await member(prisma, branchId, customerId);
  expect(groupIds.length).toBeGreaterThan(0);
  const list = await savePriceList(actor, null, {
    name: "Giá cho khách thân thiết",
    customerGroupIds: [groupIds[0]],
  });
  try {
    await savePriceItems(actor, list.id, { items: [{ targetId: productId, price: 85000 }] });
    const id = await sale(1, true);
    await setOrderCustomer(actor, id, null, customerId);
    expect((await view(id)).totals.total).toBe(100000);
    await addItems(actor, id, null, [{ productId, quantity: 1 }]);
    expect((await view(id)).totals.total).toBe(185000);
  } finally {
    await deletePriceList(actor, list.id);
  }
});
it("T3.2 hủy khoản đổi điểm trả lại số dư, ngăn giảm giá để vượt mức đổi", async () => {
  const id = await sale();
  await adjust(actor, { customerId, kind: "POINTS", amount: 50, reason: "Đổi điểm thử" }, null);
  const before = (await account()).points;
  await pay(id, 50000, "POINTS");
  await expect(
    setOrderDiscount(actor, id, null, { type: "AMOUNT", value: 10000, reason: "Thử" }, null),
  ).rejects.toThrow(/hạn mức đổi điểm/);
  const o = await view(id);
  expect(o.totals.total).toBe(100000);
  await voidPayment(actor, id, o.payments[0].id, null, "Đổi hình thức", null);
  expect((await account()).points).toBe(before);
});
it("T3.7 bỏ lượt giữ mã khi hủy khoản thu cuối, mã bị khóa không chặn hủy đơn", async () => {
  const p = await program({
    action: "promo",
    data: { name: "Mã thu thử", coded: true, rule: { kind: "ORDER", value: 5 } },
    codes: { manual: ["THU5"] },
  });
  const id = await sale();
  await choose(id, "THU5");
  await paid(id, 15000);
  expect(await prisma.promotionUsage.count({ where: { orderId: id } })).toBe(1);
  await voidPayment(actor, id, (await view(id)).payments[0].id, null, "Nhập nhầm", null);
  expect(await prisma.promotionUsage.count({ where: { orderId: id } })).toBe(0);
  await program({ action: "toggle", id: p.id, active: false });
  await cancelOrder(actor, id, null, "Khách không mua", null);
  expect((await view(id)).status).toBe("CANCELLED");
});
it("T3.12 cọc nhiều hơn tiền đơn thì hoàn đúng chênh lệch và lập một phiếu chi", async () => {
  const res = await booking({
    action: "book",
    customerId,
    tableId,
    startAt: new Date().toISOString(),
    duration: 45,
    guests: 2,
    deposit: 130000,
    items: [{ productId, quantity: 1 }],
  });
  const { orderId } = await booking({ action: "arrive", id: res.id });
  expect(billLines(await provisional(orderId!))).toEqual(
    expect.arrayContaining(["Đã đặt cọc | 130.000", "CÒN PHẢI TRẢ | 0đ", "Hoàn cọc thừa | 30.000"]),
  );
  await completeOrder(actor, orderId!, null, noPrint);
  expect(billLines(await receiptDoc(branchId, orderId!, true))).toEqual(
    expect.arrayContaining(["Đã đặt cọc | 130.000", "CÒN PHẢI TRẢ | 0đ", "Hoàn cọc thừa | 30.000"]),
  );
  const returns = await prisma.reservationDeposit.findMany({
    where: { reservationId: res.id, kind: "RETURN" },
  });
  expect(returns).toHaveLength(1);
  expect(returns[0].amount).toBe(-30000);
  expect(returns[0].voucherId).toBeTruthy();
  expect((await view(orderId!)).deposit).toBe(0);
});
it("Cọc chuyển khoản vào ngân hàng, hoàn một phần không ghi nhận thu trùng", async () => {
  const f = await prisma.cashAccount.create({
    data: { branchId, name: "Ngân hàng cọc bàn", kind: "BANK", autoKind: "BANK" },
  });
  try {
    const b = await booking({
      action: "book",
      customerId,
      tableId,
      startAt: new Date(Date.now() + 86400000).toISOString(),
      duration: 30,
      guests: 2,
      deposit: 70000,
      method: "BANK",
    });
    await booking({ action: "cancel", id: b.id, keep: 20000, reason: "Khách hủy" });
    const entries = await prisma.cashEntry.findMany({ where: { branchId, accountId: f.id } });
    expect(entries.map((e) => e.amount).sort((a, b) => a - b)).toEqual([-50000, 70000]);
  } finally {
    await prisma.cashAccount.update({ where: { id: f.id }, data: { autoKind: null } });
  }
});
