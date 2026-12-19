import { saveTranslation, translationSchema } from "@/modules/extensions/translations";
import { getCatalog } from "@/modules/menu/catalog";
import { postSales } from "@/modules/inventory/sales";
import { beforeAll, afterAll, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { P } from "@/modules/auth/permissions";
import { openOrder, addItems } from "@/modules/orders/orders";
import { getOrder } from "@/modules/orders/queries";
import { billDataFromView } from "@/modules/orders/bill";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { collectPayment } from "@/modules/payments/payments";
import { createCategory } from "@/modules/menu/categories";
import { operate, serviceAction, serviceInput, setService } from "@/modules/extensions/service";
import { execute } from "@/modules/inventory/commands";
import { commandSchema } from "@/modules/inventory/schemas";
import { ensureSeed, userId, ensureOpenShift } from "./helpers";
let branchId: string, uid: string, categoryId: string, productId: string, methodId: string;
const actor = () => ({ branchId, userId: uid, userName: "Minh" });
const inventory = async (d: unknown) =>
  (await execute(actor(), commandSchema.parse(d), newId(), { admin: true, finance: true })).id;
const sell = async (config: object, n = 1) => {
  const { id } = await setService(
    actor(),
    serviceInput.parse({ categoryId, price: n === 1 ? 0 : 100000, config, name: "Dịch vụ thử" }),
    newId(),
  );
  const { id: orderId } = await openOrder(actor(), { type: "TAKEAWAY" });
  const { itemIds } = await addItems(actor(), orderId, null, [{ productId: id, quantity: n }]);
  const itemId = itemIds[0];
  const action = (d: object, full = true, date?: Date) =>
    operate(
      actor(),
      serviceAction.parse({ orderId, itemId, ...d }),
      newId(),
      { [P.ORDER]: "ALL", ...(full ? { [P.PRICE_EDIT]: "ALL" as const } : {}) },
      date,
    );
  return {
    orderId,
    itemId,
    action,
    view: () => getOrder(branchId, orderId),
    pay: (amount: number) =>
      collectPayment(actor(), orderId, null, { methodId, amount, print: false, openDrawer: false }),
  };
};
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  uid = await userId("minh");
  await ensureOpenShift(actor());
  methodId = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  const stationId = (
    await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } })
  ).id;
  categoryId = (await createCategory(actor(), { name: "Thử dịch vụ", stationId, active: true })).id;
  productId = (
    await prisma.product.create({
      data: { branchId, categoryId, code: "TEST6BF", name: "Canh", price: 50000 },
    })
  ).id;
});
afterAll(async () => {
  await prisma.stockPolicy.updateMany({ where: { branchId }, data: { enabled: false } });
});
it("T6A.5 Chặn thu khi đang chạy, phân quyền sửa giờ và ghi nhật ký", async () => {
  const s = await sell({ kind: "TIMED", hourly: 60000 });
  await expect(s.pay(60000)).rejects.toThrow(/Dừng tính giờ/);
  const end = Math.floor(Date.now() / 1000);
  const change = { op: "change", start: end - 3660, end, reason: "Bù giờ nhận phòng" };
  await expect(s.action(change, false)).rejects.toThrow();
  await expect(s.action({ ...change, reason: "" })).rejects.toThrow(/lý do/);
  await s.action(change);
  const row = await prisma.timeSession.findUniqueOrThrow({ where: { itemId: s.itemId } });
  expect(await prisma.auditLog.count({ where: { action: "time.change", entityId: row.id } })).toBe(
    1,
  );
  expect((await s.view()).totals.total).toBe(75000);
  await s.action({ op: "resume" });
  await s.action({ op: "stopAll" });
  expect(billDataFromView(await s.view()).lines[0].timeLines?.[0].amount).toBe(75000);
});
it("T6B.1–3 Bốn vé, ba lượt, một món ngoài, bếp và kho theo món con", async () => {
  await inventory({ op: "policy", enabled: true, allowNegative: true });
  const ingredientId = await inventory({
    op: "ingredient",
    kind: "RAW",
    name: "Rau thử",
    code: "TEST6RAU",
    groupName: "Thử",
    unit: "kg",
    costMode: "AVERAGE",
    unitCost: 10000,
  });
  await inventory({
    op: "recipes",
    recipes: [
      { targetId: productId, target: "PRODUCT", lines: [{ ingredientId, qtyMilli: 1000 }] },
    ],
  });
  const s = await sell(
    { kind: "BUFFET_TICKET", limits: [{ categoryId, limit: 2 }], minutes: 90 },
    4,
  );
  await addItems(actor(), s.orderId, null, [{ productId, quantity: 1 }]);
  const round = { op: "round", parts: [{ productId, quantity: 2 }] };
  await expect(s.action({ ...round, parts: [...round.parts, ...round.parts] })).rejects.toThrow(
    /Vượt/,
  );
  await expect(s.action(round, true, new Date(Date.now() + 91 * 60000))).rejects.toThrow(/hết giờ/);
  for (let i = 0; i < 3; i++) expect((await s.action(round)).ticketIds).toHaveLength(1);
  const view = await s.view(),
    bill = billDataFromView(view);
  expect(view.items.find((i) => i.id === s.itemId)?.buffet?.rounds).toBe(3);
  expect(bill.lines).toHaveLength(2);
  expect(bill.lines.find((i) => i.quantity === 4)?.children).toEqual([]);
  expect(view.totals.total).toBe(450000);
  await s.pay(view.totals.total);
  await postSales(branchId);
  const sum = await prisma.stockMovement.aggregate({
    where: { ingredientId, itemId: s.itemId, kind: "SALE" },
    _sum: { qtyMilli: true },
  });
  expect(Number(sum._sum.qtyMilli)).toBe(-6000);
});

it("T6C.1–2 Tên Việt dự phòng và tên phụ không thay giá", async () => {
  const { id } = await openOrder(actor(), { type: "TAKEAWAY" });
  await addItems(actor(), id, null, [{ productId, quantity: 1 }]);
  const view = async () => billDataFromView(await getOrder(branchId, id));
  const before = await view();
  try {
    expect((await getCatalog(branchId, "ja")).products.find((p) => p.id === productId)?.name).toBe(
      "Canh",
    );
    for (const d of [{ targetId: productId, name: "スープ" }, {}])
      await saveTranslation(actor(), translationSchema.parse({ ...d, lang: "ja" }), newId());
    const after = await view();
    expect(after.lines[0]).toMatchObject({ name: "Canh", subtitle: "スープ" });
    expect(after.total).toBe(before.total);
  } finally {
    await saveTranslation(actor(), translationSchema.parse({ lang: "vi" }), newId());
  }
});
