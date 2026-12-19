import { beforeAll, afterAll, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { createCategory } from "@/modules/menu/categories";
import { saveProduct } from "@/modules/menu/products";
import { openOrder, addItems, chooseBenefits, cancelOrder } from "@/modules/orders/orders";
import { splitOrder } from "@/modules/orders/table-ops";
import { getOrder } from "@/modules/orders/queries";
import { setOrderDiscount } from "@/modules/orders/discounts";
import { deletePriceList, savePriceList, savePriceItems } from "@/modules/price-lists/price-lists";
import { collectPayment, voidPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { createCustomer, setOrderCustomer } from "@/modules/payments/customers";
import { adjust, cashMovement, accountInfo } from "@/modules/crm/accounts";
import { book, bookingSchema } from "@/modules/crm/reservations";
import { managePromo, campaignSchema } from "@/modules/crm/promotions";
import { choiceSchema } from "@/modules/crm/discounts";
import { saveSetup, setupSchema, member } from "@/modules/crm/profiles";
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
  await setup({ action: "policy", data: { enabled: true, minPoints: 1, debtEnabled: true } });
  await setup({
    action: "customer",
    id: customerId,
    data: { name: "Thử CRM", phone: "0909900001", debtLimit: 50000 },
  });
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
    data: { enabled: true, earnEvery: 25000, minPoints: 1, debtEnabled: true },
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
it("T3.10 hạn mức nợ và thu nợ có phiếu", async () => {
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
it("T3.12 chống trùng lịch khi đặt đồng thời và hoàn cọc, giữ một phần", async () => {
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
  expect((await overview(branchId)).stats.kept).toBe(10000);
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
  await expect(paid(id, 1000)).rejects.toThrow(/cọc/);
  await expect(pay(id, 10000, "DEPOSIT")).rejects.toThrow(/cọc/);
  await pay(id, 20000, "DEPOSIT");
  expect((await view(id)).deposit).toBe(0);
  await pay(id, 10000, "POINTS");
  await paid(id, 60000);
  const o = await view(id);
  expect(o.totals.total).toBe(90000);
  expect(o.totals.paidTotal).toBe(90000);
  expect(o.status).toBe("COMPLETED");
});
it("Excel chặn nhập lại khách trùng số điện thoại", async () => {
  await expect(importExcel(actor, await workbook(branchId))).rejects.toThrow(/đã có/);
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
  await pay(orderId!, 100000, "DEPOSIT");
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
