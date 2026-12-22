import ExcelJS from "exceljs";
import { template, parseWorkbook } from "@/modules/inventory/excel";
import { beforeAll, afterAll, it, expect } from "vitest";
import { ensureSeed, userId, ensureOpenShift } from "./helpers";
import { salaryVoucher, header, currentDay } from "@/modules/inventory/ledger";
import { prisma, transaction } from "@/lib/db";
import { newId } from "@/lib/id";
import type { AuditActor } from "@/modules/audit/audit";
import { createCategory } from "@/modules/menu/categories";
import {
  openOrder,
  addItems,
  setWeight,
  sendToKitchen,
  returnItem,
  serveItem,
  cancelItem,
  type NewItem,
} from "@/modules/orders/orders";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { collectPayment, voidPayment } from "@/modules/payments/payments";
import { createRefund } from "@/modules/refunds/refunds";
import { execute } from "@/modules/inventory/commands";
import { commandSchema } from "@/modules/inventory/schemas";
import { postSales } from "@/modules/inventory/sales";
import { overview, financials } from "@/modules/inventory/reports";

let a: AuditActor,
  branchId: string,
  categoryId: string,
  cash: string,
  bank: string,
  vendor: string,
  methodId: string;
const full = { admin: true, finance: true };
const run = async (d: unknown, key = newId()) =>
  (await execute(a, commandSchema.parse(d), key, full)).id;
const view = () => overview(branchId, full);
async function ingredient(code: string, extra: object = {}) {
  return run({
    op: "ingredient",
    kind: "RAW",
    name: code,
    code,
    groupName: "Thử",
    unit: "kg",
    costMode: "AVERAGE",
    unitCost: 10000,
    ...extra,
  });
}
async function product(code: string, extra: object = {}) {
  return (
    await prisma.product.create({
      data: { categoryId, branchId, code, name: code, price: 100000, ...extra },
    })
  ).id;
}
const recipe = (targetId: string, ingredientId: string, qtyMilli = 1000, target = "PRODUCT") =>
  run({ op: "recipes", recipes: [{ targetId, target, lines: [{ ingredientId, qtyMilli }] }] });
async function stock(id: string) {
  const sum = await prisma.stockMovement.aggregate({
    where: { branchId, ingredientId: id },
    _sum: { qtyMilli: true, value: true },
  });
  return { qty: Number(sum._sum.qtyMilli), value: Number(sum._sum.value) };
}
const count = (ingredientId: string, actual: number) =>
  run({ op: "count", lines: [{ ingredientId, actual }] });
async function sale(lines: NewItem[], weight?: string) {
  const { id } = await openOrder(a, { type: "TAKEAWAY" });
  const { itemIds } = await addItems(a, id, null, lines);
  if (weight) await setWeight(a, id, null, itemIds[0], weight);
  const o = await prisma.order.findUniqueOrThrow({ where: { id } });
  await collectPayment(a, id, null, { methodId, amount: o.total, print: false, openDrawer: false });
  return { id, itemId: itemIds[0], amount: o.total };
}
const buy = (ingredientId: string, price: number, quantity = 1000, extra: object = {}) =>
  run({
    op: "purchase",
    supplierId: vendor,
    items: [{ ingredientId, price, quantity, unit: "kg" }],
    ...extra,
  });
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  a = { branchId, userId: await userId("minh"), userName: "Chủ quán" };
  await ensureOpenShift(a);
  const stationId = (
    await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } })
  ).id;
  categoryId = (await createCategory(a, { name: "Thử kho", active: true, stationId })).id;
  methodId = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  cash = await run({ op: "account", kind: "CASH", name: "Quỹ kho", opening: 900000 });
  bank = await run({ op: "account", kind: "BANK", name: "Ngân hàng", opening: 100000 });
  vendor = await run({ op: "supplier", code: "NCCK", name: "Kho nguyên liệu" });
  await run({ op: "policy", enabled: true, allowNegative: true });
});
afterAll(async () => {
  if (!branchId) return;
  await prisma.stockPolicy.updateMany({ where: { branchId }, data: { enabled: false } });
  await prisma.cashAccount.updateMany({ where: { branchId }, data: { autoKind: null } });
});
it("T4.1 mua 2 thùng, xuất 5 chai còn 43", async () => {
  const id = await ingredient("K01", {
    unit: "chai",
    conversions: [{ unit: "thùng", factorMilli: 24000 }],
  });
  await run({
    op: "purchase",
    supplierId: vendor,
    items: [{ ingredientId: id, unit: "thùng", quantity: 2000, price: 240000 }],
  });
  await run({
    op: "issue",
    ingredientId: id,
    qtyMilli: 5000,
    reason: "Tiếp khách",
    kind: "INTERNAL",
  });
  expect(await stock(id)).toEqual({ qty: 43000, value: 430000 });
});
it("T4.2 mỗi món trừ đúng từng nguyên liệu khi trả đủ", async () => {
  const x = await ingredient("K02"),
    y = await ingredient("K02B"),
    p = await product("K02P");
  await run({
    op: "recipes",
    recipes: [
      {
        target: "PRODUCT",
        targetId: p,
        lines: [
          { ingredientId: x, qtyMilli: 200 },
          { ingredientId: y, qtyMilli: 100 },
        ],
      },
    ],
  });
  await sale([{ productId: p, quantity: 2 }]);
  await postSales(branchId);
  expect((await stock(x)).qty).toBe(-400);
  expect((await stock(y)).qty).toBe(-200);
});
it("T4.3 một cỡ thay định lượng gốc, topping và combo nhân đúng một lần", async () => {
  const x = await ingredient("K03"),
    p = await product("K03P"),
    variant = (
      await prisma.productVariant.create({ data: { productId: p, name: "L", price: 100000 } })
    ).id;
  const g = await prisma.modifierGroup.create({
    data: {
      branchId,
      name: "K03M",
      allowQuantity: true,
      links: { create: { productId: p } },
      modifiers: { create: { name: "Trứng" } },
    },
    include: { modifiers: true },
  });
  const m = g.modifiers[0].id;
  const combo = await product("K03C", {
    kind: "COMBO",
    comboItems: { create: { productId: p, quantity: 2, variantId: variant } },
  });
  await recipe(p, x, 100);
  await recipe(variant, x, 150, "VARIANT");
  await recipe(m, x, 20, "MODIFIER");
  await sale([
    { productId: combo, quantity: 2 },
    { productId: p, variantId: variant, quantity: 2, modifiers: [{ modifierId: m, quantity: 2 }] },
  ]);
  await postSales(branchId);
  expect((await stock(x)).qty).toBe(-(4 * 150 + 2 * (150 + 40)));
});
it("T4.4 bán theo cân 1,35 kg", async () => {
  const x = await ingredient("K04"),
    p = await product("K04P", { byWeight: true, unit: "kg" });
  await recipe(p, x);
  await sale([{ productId: p }], "1.35");
  await postSales(branchId);
  expect((await stock(x)).qty).toBe(-1350);
});
it("T4.5 sơ chế trừ nguyên liệu, bán chỉ trừ bán thành phẩm", async () => {
  const x = await ingredient("K05"),
    y = await ingredient("K05S", { kind: "SEMI" }),
    p = await product("K05P");
  await count(x, 5000);
  await recipe(y, x, 2000, "SEMI");
  await recipe(p, y, 500);
  await run({ op: "produce", ingredientId: y, qtyMilli: 2000 });
  await sale([{ productId: p }]);
  await postSales(branchId);
  expect(await stock(x)).toEqual({ qty: 1000, value: 10000 });
  expect(await stock(y)).toEqual({ qty: 1500, value: 30000 });
  await expect(recipe(y, y, 1000, "SEMI")).rejects.toThrow();
});
it("T4.6 chạy lại song song không trừ hai lần và giữ công thức cũ", async () => {
  const x = await ingredient("K06"),
    p = await product("K06P");
  await recipe(p, x);
  const order = await sale([{ productId: p }]);
  await Promise.all([postSales(branchId), postSales(branchId)]);
  await recipe(p, x, 2000);
  await postSales(branchId);
  expect((await stock(x)).qty).toBe(-1000);
  expect(await prisma.stockMovement.count({ where: { sourceId: order.id, kind: "SALE" } })).toBe(1);
});
it("T4.7 hoàn từng phần trước khi tác vụ chạy, số lượng và giá vốn khớp", async () => {
  const x = await ingredient("K07"),
    p = await product("K07P");
  await count(x, 5000);
  await recipe(p, x, 255);
  const order = await sale([{ productId: p, quantity: 3 }]);
  for (const quantity of [1, 2])
    await createRefund(a, null, {
      orderId: order.id,
      lines: [{ id: order.itemId, quantity }],
      methodId,
      reason: "Trả lại",
      restock: true,
      print: false,
    });
  expect(await stock(x)).toEqual({ qty: 5000, value: 50000 });
});
it("T4.8 bình quân gia quyền theo tồn thực tế sau mỗi lần nhập", async () => {
  const x = await ingredient("K08");
  await buy(x, 10000, 2000);
  await run({ op: "issue", ingredientId: x, qtyMilli: 1000, kind: "WASTE", reason: "Vỡ" });
  await buy(x, 30000);
  expect((await view()).ingredients.find((i) => i.id === x)?.cost).toBe(20000);
});
it("T4.9 phân bổ phí, giảm giá, phiếu tạm chỉ ghi sổ một lần", async () => {
  const x = await ingredient("K09"),
    y = await ingredient("K09B");
  const id = await run({
    op: "purchase",
    supplierId: vendor,
    draft: true,
    discount: 4000,
    costs: [{ label: "Vận chuyển", amount: 8000 }],
    items: [x, y].map((ingredientId, k) => ({
      ingredientId,
      unit: "kg",
      quantity: 1000,
      price: k ? 30000 : 10000,
    })),
  });
  expect((await stock(x)).qty).toBe(0);
  const finish = { op: "finish", kind: "purchase", id };
  await run(finish);
  await expect(run(finish)).rejects.toThrow();
  expect((await stock(x)).value).toBe(11000);
  expect((await stock(y)).value).toBe(33000);
});
it("T4.10 cân bằng ghi chênh lệch tiền và lượng", async () => {
  const x = await ingredient("K10");
  await buy(x, 20000, 5000);
  const id = await run({ op: "count", draft: true, lines: [{ ingredientId: x, actual: 2500 }] });
  await run({ op: "finish", kind: "count", id });
  const l = await prisma.stockCountItem.findFirstOrThrow({ where: { countId: id } });
  expect(Number(l.varianceValue)).toBe(-50000);
  expect((await stock(x)).qty).toBe(2500);
});
it("T4.11 tồn và giá trị báo cáo khớp tổng sổ từng nguyên liệu", async () => {
  for (const i of (await view()).ingredients)
    expect({ qty: i.qty, value: i.value }).toEqual(await stock(i.id));
});
it("T4.12 nợ bằng đầu kỳ cộng nhập trừ hàng trả và tiền đã trả", async () => {
  const x = await ingredient("K12"),
    supplierId = await run({ op: "supplier", code: "K12", name: "Kho 12", openingDebt: 5000 });
  const purchaseId = await buy(x, 10000, 10000, { supplierId, paid: 25000, accountId: cash });
  const itemId = (await prisma.purchaseOrderItem.findFirstOrThrow({ where: { purchaseId } })).id;
  await run({ op: "return", itemId, qtyMilli: 2000 });
  await expect(run({ op: "return", itemId, qtyMilli: 9000 })).rejects.toThrow();
  await run({ op: "pay", supplierId, amount: 30000, accountId: bank });
  expect((await view()).vendors.find((v) => v.id === supplierId)?.debt).toBe(30000);
});
it("T4.13 chuyển quỹ bảo toàn tổng tiền, gửi lại cùng mã chỉ ghi một cặp", async () => {
  await run({ op: "account", kind: "WALLET", name: "Ví giữ nguyên", opening: 7000 });
  const before = (await view()).funds,
    key = newId();
  const cmd = { op: "transfer", fromId: cash, toId: bank, amount: 20000 };
  await Promise.all([run(cmd, key), run(cmd, key)]);
  const after = (await view()).funds;
  const sum = (funds: typeof before) => funds.reduce((s, f) => s + f.balance, 0);
  expect(sum(after)).toBe(sum(before));
  for (const row of after) {
    const total = await prisma.cashEntry.aggregate({
      where: { accountId: row.id },
      _sum: { amount: true },
    });
    expect(row.balance).toBe(total._sum.amount);
    expect(row.balance - before.find((b) => b.id === row.id)!.balance).toBe(
      row.id === cash ? -20000 : row.id === bank ? 20000 : 0,
    );
  }
});
it("T4.14 chặn chốt phiếu trước ngày khóa và ghi lùi ngày thiếu quyền", async () => {
  const x = await ingredient("K14");
  const d = {
    op: "count",
    lines: [{ ingredientId: x, actual: 1000 }],
    day: "2001-01-01",
    draft: true,
  };
  const id = await run(d);
  await expect(
    execute(a, commandSchema.parse(d), newId(), { ...full, admin: false }),
  ).rejects.toThrow();
  await run({ op: "lock", through: d.day });
  await expect(run({ op: "finish", kind: "count", id })).rejects.toThrow(/khóa/);
  await expect(run(d)).rejects.toThrow(/khóa/);
});
it("T4.15 báo cáo và quỹ khớp doanh thu, giá vốn, chi phí lương", async () => {
  const x = await ingredient("K15"),
    p = await product("K15P");
  await recipe(p, x);
  const b = await view(),
    prev = await financials(branchId, b);
  const order = await sale([{ productId: p }]);
  await postSales(branchId);
  await run({
    op: "cash",
    accountId: cash,
    kind: "SALARY",
    category: "Lương",
    includeInProfit: true,
    amount: 25000,
  });
  const d = await view(),
    next = await financials(branchId, d);
  expect(next.profit - prev.profit).toBe(order.amount - 10000 - 25000);
  expect(
    d.funds.find((f) => f.id === cash)!.balance - b.funds.find((f) => f.id === cash)!.balance,
  ).toBe(order.amount - 25000);
});
it("hủy nước chưa giao không tính hao hụt dù POS báo sẵn sàng", async () => {
  const x = await ingredient("KNUOC"),
    p = await product("KNUOCP", { kitchenHidden: true });
  await recipe(p, x);
  await count(x, 2000);
  const { id } = await openOrder(a, { type: "TAKEAWAY" });
  const {
    itemIds: [itemId],
  } = await addItems(a, id, null, [{ productId: p, quantity: 2 }]);
  await sendToKitchen(a, id, null);
  expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: itemId } })).status).toBe(
    "READY",
  );
  await cancelItem(a, id, null, itemId, { reason: "Đổi nước" }, null);
  expect((await stock(x)).qty).toBe(2000);
});
it("Kiểm đồ không nhập lại, hủy sau chế biến và chặn bán âm", async () => {
  const x = await ingredient("K16"),
    p = await product("K16P");
  await recipe(p, x);
  await count(x, 2000);
  const { id } = await openOrder(a, { type: "TAKEAWAY" });
  const {
    itemIds: [itemId],
  } = await addItems(a, id, null, [{ productId: p, quantity: 2 }]);
  await sendToKitchen(a, id, null);
  await serveItem(a, id, null, itemId, 1);
  await returnItem(a, id, null, itemId, 1, "Đổ", false, { allowed: true, by: null });
  await prisma.orderItem.update({ where: { id: itemId }, data: { status: "READY" } });
  await cancelItem(a, id, null, itemId, { reason: "Hỏng" }, null);
  expect((await stock(x)).qty).toBe(0);
  await run({ op: "policy", enabled: true, allowNegative: false });
  await expect(sale([{ productId: p }])).rejects.toThrow(/tồn kho/);
});
it("Excel nhập định lượng theo ID và tạo phiếu tạm, sai mã không nhập", async () => {
  const i = await ingredient("K17"),
    p = await product("K17P");
  for (const type of ["recipes", "purchase"] as const) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await template(branchId, type));
    const s = wb.worksheets[0];
    s.addRow(type === "purchase" ? ["K17", "kg", 2, 5000] : [p, "K17", "0,35"]);
    const d = await parseWorkbook(branchId, type, await wb.xlsx.writeBuffer(), vendor);
    const id = await run(d);
    if (type === "recipes")
      expect((await view()).targets.find((t) => t.id === p)?.lines).toEqual([
        { ingredientId: i, qtyMilli: 350 },
      ]);
    else expect((await view()).orders.find((o) => o.id === id)?.draft).toBe(true);
    s.addRow(type === "purchase" ? ["BAD", "kg", 1, 1000] : [p, "BAD", 1]);
    await expect(
      parseWorkbook(branchId, type, await wb.xlsx.writeBuffer(), vendor),
    ).rejects.toThrow(/nguyên liệu/);
  }
});
it("Tách quyền quản lý kho với thu chi và không nhận dữ liệu ngoài chi nhánh", async () => {
  const restricted = { admin: false, finance: false };
  await expect(
    execute(
      a,
      commandSchema.parse({ op: "transfer", fromId: cash, toId: bank, amount: 1000 }),
      newId(),
      restricted,
    ),
  ).rejects.toThrow();
  await expect(
    run({ op: "pay", supplierId: newId(), accountId: cash, amount: 1000 }),
  ).rejects.toThrow();
  expect((await overview(branchId, restricted)).funds).toHaveLength(0);
});
it("Phiếu tạm sửa được, phiếu hoàn thành và số đếm cũ không được ghi đè", async () => {
  const i = await ingredient("K18");
  const p = await buy(i, 20000, 1000, { draft: true });
  await buy(i, 25000, 2000, { replaceId: p });
  await expect(buy(i, 10000, 5000, { replaceId: p })).rejects.toThrow();
  await expect(
    run({ op: "count", lines: [{ ingredientId: i, actual: 3000, expected: 1000 }] }),
  ).rejects.toThrow(/thay đổi/);
  expect(await stock(i)).toEqual({ qty: 2000, value: 50000 });
});
it("Khoản thu một phần chưa xuất kho, hủy trả đúng quỹ gốc khi đổi mặc định", async () => {
  const i = await ingredient("K19"),
    p = await product("K19P");
  await count(i, 2000);
  await recipe(p, i);
  const { id } = await openOrder(a, { type: "TAKEAWAY" });
  await addItems(a, id, null, [{ productId: p }]);
  await collectPayment(a, id, null, { methodId, amount: 20000, print: false, openDrawer: false });
  expect(await prisma.stockEvent.count({ where: { orderId: id } })).toBe(0);
  const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: id } });
  await run({ op: "account", kind: "CASH", name: "Két dự phòng" });
  await voidPayment(a, id, payment.id, null, "Thu nhầm", null);
  const entries = await prisma.cashEntry.findMany({ where: { sourceId: payment.id } });
  expect(entries).toHaveLength(2);
  expect(entries.every((e) => e.accountId === cash)).toBe(true);
  expect(entries.reduce((s, e) => s + e.amount, 0)).toBe(0);
  await run({ op: "defaultAccount", accountId: cash });
});
it("Trả lương tự vào đúng quỹ mặc định và không lập trùng phiếu", async () => {
  const h = header(a, await currentDay(branchId)),
    source = newId();
  const salary = () => transaction((tx) => salaryVoucher(tx, h, source, 90000, { method: "BANK" }));
  const [first, retry] = await Promise.all([salary(), salary()]);
  expect(first).toBe(retry);
  expect(await prisma.cashEntry.findUniqueOrThrow({ where: { id: first } })).toMatchObject({
    accountId: bank,
    amount: -90000,
    includeInProfit: true,
  });
});
it("Giá cố định và lãi theo kênh sau chiết khấu, phí giao hàng", async () => {
  const i = await ingredient("K20", { costMode: "FIXED" }),
    p = await product("K20P");
  await buy(i, 15000, 5000);
  await recipe(p, i);
  const order = await sale([{ productId: p }]);
  await postSales(branchId);
  const channel = await prisma.salesChannel.create({ data: { branchId, name: "Kênh thử GD4" } });
  await prisma.order.update({
    where: { id: order.id },
    data: { channelId: channel.id, channelName: channel.name },
  });
  await prisma.appReceivable.create({
    data: {
      branchId,
      channelId: channel.id,
      orderId: order.id,
      amount: order.amount,
      commission: 15000,
      fee: 2000,
      net: order.amount - 17000,
      businessDay: await currentDay(branchId),
    },
  });
  const report = await financials(branchId, await view());
  expect(report.channels.find((c) => c.name === channel.name)).toMatchObject({
    profit: order.amount - 27000,
    cogs: 10000,
    fees: 17000,
  });
});
