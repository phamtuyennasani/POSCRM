import { openOrder } from "@/modules/orders/orders";
import { mergeOrders } from "@/modules/orders/table-ops";
import { it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { newToken } from "@/modules/auth/session";
import { newId } from "@/lib/id";
import { createCategory } from "@/modules/menu/categories";
import { ensureSeed, userId, noParams, request } from "./helpers";
import { POST } from "@/app/api/pos/online/route";
import {
  place,
  storefront,
  track,
  incoming,
  verifyOrder,
  resolveOnline,
  saveShop,
  orderInput,
} from "@/modules/extensions/shop";
import { allowedPath } from "@/modules/access/zone";
it("T6F.1–3 Đơn nội bộ cần mã xác nhận, gửi bếp một lần, khách thấy lý do từ chối, tách API nội bộ", async () => {
  const { branch: b } = await ensureSeed(),
    branchId = b.id;
  const a = { branchId, userId: await userId("minh"), userName: "Minh" };
  const config = { enabled: true, pause: false, start: "00:00", end: "00:00", intro: "Quán thử" };
  const stationId = (
    await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } })
  ).id;
  const c = await createCategory(a, { name: "Online", stationId, active: true });
  const p = await prisma.product.create({
    data: { branchId, name: "Món thử web", price: 45000, categoryId: c.id, code: "GD6F" },
  });
  await saveShop(a, config, newId());
  try {
    expect((await storefront(b.code)).items.some((i) => i.id === p.id)).toBe(true);
    for (const op of ["ACCEPTED", "REJECTED"] as const) {
      const auth = { phone: "0912345678", token: newToken() };
      const d = orderInput.parse({
        ...auth,
        name: "Khách thử",
        code: b.code,
        delivery: false,
        prepaid: false,
        pickupAt: new Date(Date.now() + 3600000).toISOString(),
        lines: [{ productId: p.id, quantity: 2, price: p.price }],
      });
      await place(d);
      const row = (await incoming(branchId)).find(
        (i) => i.status === "VERIFY" && i.phone === d.phone,
      )!;
      const input = { op, id: row.id, reason: "Hết món" };
      await expect(resolveOnline(a, input, newId())).rejects.toThrow();
      await expect(verifyOrder({ ...auth, pin: "000000" })).rejects.toThrow();
      await verifyOrder({ ...auth, pin: row.pin });
      await expect(verifyOrder({ ...auth, pin: row.pin })).rejects.toThrow();
      const result = await resolveOnline(a, input, newId());
      await expect(resolveOnline(a, input, newId())).rejects.toThrow();
      await expect(track({ ...auth, phone: "0900000000" })).rejects.toThrow();
      const status = await track(auth);
      expect(status.status).toBe(op);
      if (op === "REJECTED") expect(status.reason).toBe("Hết món");
      else {
        expect(result.tickets.length).toBeGreaterThan(0);
        expect(status.total).toBe(90000);
        const other = await openOrder(a, { type: "TAKEAWAY" });
        for (const [target, source] of [
          [other.id, result.orderId!],
          [result.orderId!, other.id],
        ]) {
          await expect(mergeOrders(a, target, null, { sourceOrderIds: [source] })).rejects.toThrow(
            /online/,
          );
        }
        expect(await track(auth)).toMatchObject({ status: "ACCEPTED", paid: false, total: 90000 });
      }
    }
    await saveShop(a, { ...config, pause: true }, newId());
    expect((await storefront(b.code)).open).toBe(false);
    expect(allowedPath("guest", "/api/pos/online", "POST")).toBe(false);
    expect((await POST(request("/api/pos/online"), noParams)).status).toBe(401);
  } finally {
    await saveShop(a, { ...config, enabled: false }, newId());
  }
});
