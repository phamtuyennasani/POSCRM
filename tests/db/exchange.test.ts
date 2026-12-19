import { expect, it } from "vitest";
import { newId } from "@/lib/id";
import { prisma } from "@/lib/db";
import { ensureOpenShift, ensureSeed, userId } from "./helpers";
import { saveCurrency, todayRates, exchangeDesk } from "@/modules/extensions/exchange";
import { converted, minorUnits } from "@/modules/extensions/currency";
import { currentDay } from "@/modules/inventory/ledger";
import { openOrder, addItems } from "@/modules/orders/orders";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { collectPayment } from "@/modules/payments/payments";
import { closeShift, getShift } from "@/modules/shifts/shifts";
it("T6D.1–3 Thu USD và tiền Việt, giữ tỷ giá, đối soát riêng và không thu lặp", async () => {
  expect(converted(1, "USD", "25050")).toBe(251);
  expect(minorUnits("1,235", "USD")).toBeNull();
  const branchId = (await ensureSeed()).branch.id,
    a = { branchId, userId: await userId("minh"), userName: "Minh" };
  const shiftId = await ensureOpenShift(a);
  const was = (await getShift(branchId, shiftId)).summary.expectedCash;
  const methodId = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  const day = await currentDay(branchId),
    code = "USD";
  const save = (rate: string, d = day, active = true) =>
    saveCurrency(a, { code, day: d, active, rate }, newId());
  const { id: rateId } = await save("25000");
  try {
    const category = await prisma.category.create({ data: { name: "Tỷ giá", branchId } });
    const product = await prisma.product.create({
      data: {
        name: "Thử ngoại tệ",
        branchId,
        categoryId: category.id,
        code: "FXTEST",
        price: 1200000,
      },
    });
    const { id, code: orderCode } = await openOrder(a, { type: "TAKEAWAY" });
    await addItems(a, id, null, [{ productId: product.id, quantity: 1 }]);
    const input = {
      methodId,
      amount: 750000,
      foreign: { code, rateId, minor: 3000 },
      print: false,
      openDrawer: false,
    };
    await expect(collectPayment(a, id, null, { ...input, amount: 740000 })).rejects.toThrow(
      /quy đổi/,
    );
    await expect(
      collectPayment(a, id, null, { ...input, amount: 1, split: { index: 1, count: 2 } }),
    ).rejects.toThrow(/đã chia/);
    const key = newId();
    await collectPayment(a, id, null, input, key);
    await collectPayment(a, id, null, input, key);
    const r = await collectPayment(a, id, null, {
      methodId,
      amount: 450000,
      received: 500000,
      print: false,
      openDrawer: false,
    });
    expect(r.change).toBe(50000);
    await save("28000", "2099-10-08");
    await save("26500");
    expect((await todayRates(branchId)).find((r) => r.code === code)?.rateId).not.toBe(rateId);
    expect(
      (await exchangeDesk(branchId)).payments.find(
        (p) => p.order === orderCode && p.original === 3000,
      ),
    ).toMatchObject({ original: 3000, rate: 25000, amount: 750000 });
    const v = (await getShift(branchId, shiftId)).summary;
    expect(v.expectedCash).toBe(was + 450000);
    expect(v.foreign).toContainEqual({ code, expected: 3000, converted: 750000, change: 0 });
    const close = { countedCash: v.expectedCash, expectedCash: v.expectedCash, print: false };
    await expect(closeShift(a, shiftId, close)).rejects.toThrow(/ngoại tệ/);
    await closeShift(a, shiftId, {
      ...close,
      foreignCount: [{ code, expected: 3000, counted: 3000 }],
    });
    expect((await getShift(branchId, shiftId)).summary.foreign?.[0].counted).toBe(3000);
  } finally {
    await save("25000", day, false);
  }
});
