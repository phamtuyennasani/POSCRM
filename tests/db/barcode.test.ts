import { expect, it } from "vitest";
import { newId } from "@/lib/id";
import { prisma } from "@/lib/db";
import { ensureSeed, userId } from "./helpers";
import { bars, decodeLabel, encodeLabel, sample, layoutSchema } from "@/modules/extensions/barcode";
import { setFormat, scan } from "@/modules/extensions/labels";
import { openOrder } from "@/modules/orders/orders";
import { getOrder } from "@/modules/orders/queries";
it("T6E.1–2 1,350 kg vào đơn, từ chối tem sai và không nhân đôi", async () => {
  const branchId = (await ensureSeed()).branch.id,
    a = { branchId, userId: await userId("minh"), userName: "Minh" };
  const c = await prisma.category.create({ data: { branchId, name: "Tem mẫu" } });
  await prisma.product.create({
    data: {
      branchId,
      name: "Cá mẫu",
      code: "CA6E",
      barcode: "12345",
      byWeight: true,
      unit: "kg",
      categoryId: c.id,
      price: 100000,
    },
  });
  await setFormat(a, { layout: sample, active: true, paper: { width: 50, height: 40 } }, newId());
  const barcode = encodeLabel(sample, "12345", 1350);
  expect(bars(barcode)).toHaveLength(95);
  expect(decodeLabel(sample, barcode)).toEqual({ product: "12345", grams: 1350 });
  expect(layoutSchema.safeParse({ ...sample, weight: 4 }).success).toBe(false);
  const { id } = await openOrder(a, { type: "TAKEAWAY" });
  const view = () => getOrder(branchId, id);
  const d = { orderId: id, version: (await view()).version, barcode };
  await expect(
    scan(a, { ...d, barcode: barcode.slice(0, 12) + ((Number(barcode.at(-1)) + 1) % 10) }, newId()),
  ).rejects.toThrow(/Tem cân/);
  expect((await view()).items).toHaveLength(0);
  const key = newId();
  await scan(a, d, key);
  await scan(a, d, key);
  const v = await view();
  expect(v.items).toHaveLength(1);
  expect(v.items[0]).toMatchObject({ quantity: 1.35, pendingWeight: false, amount: 135000 });
});
