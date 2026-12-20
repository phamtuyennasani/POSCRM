import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import * as ordersRoute from "@/app/api/orders/route";
import * as orderRoute from "@/app/api/orders/[id]/route";
import * as itemsRoute from "@/app/api/orders/[id]/items/route";
import * as sendRoute from "@/app/api/orders/[id]/send/route";
import * as cancelItemRoute from "@/app/api/orders/[id]/items/[itemId]/cancel/route";
import * as floorRoute from "@/app/api/pos/floor/route";
import { ensureSeed, loginAs, noParams, params, request, resetUser, userId } from "./helpers";

// 1A.5.21: thao tác bán hàng đi qua API JSON; ứng dụng phục vụ (GĐ7) dùng lại đúng các API này.
let cashier: string;
let waiter: string;
let kitchen: string;
let tableId: string;
let productId: string;

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "tuan", "long", "hoa"]) await resetUser(u);
  cashier = await loginAs("mai", "1111");
  waiter = await loginAs("tuan", "3333", "app");
  kitchen = await loginAs("long", "4444");
  const branch = await prisma.branch.findFirstOrThrow();
  const station = await prisma.station.findFirstOrThrow({
    where: { branchId: branch.id, name: "Bếp nóng" },
  });
  const cat = await prisma.category.create({
    data: { branchId: branch.id, name: "API món", stationId: station.id },
  });
  productId = (
    await prisma.product.create({
      data: {
        branchId: branch.id,
        code: "API-01",
        name: "API phở",
        categoryId: cat.id,
        price: 55000,
      },
    })
  ).id;
  const area = await prisma.area.create({ data: { branchId: branch.id, name: "API khu" } });
  tableId = (
    await prisma.diningTable.create({
      data: { branchId: branch.id, areaId: area.id, name: "API 1" },
    })
  ).id;
});

// Phiếu bếp tạo trong kiểm thử nằm chờ trong hàng đợi in: dọn đi để kiểm thử hàng đợi khác không bị lẫn
afterAll(async () => {
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "kt:" } },
  });
});

describe("API đơn hàng", () => {
  it("phục vụ mở bàn, gọi món, gửi bếp qua API; bếp không mở được đơn", async () => {
    const denied = await ordersRoute.POST(
      request("/api/orders", { token: kitchen, body: { tableIds: [tableId], guestCount: 2 } }),
      noParams,
    );
    expect(denied.status).toBe(403);

    const headers = { "idempotency-key": `api-open-${Date.now()}` };
    const r1 = await ordersRoute.POST(
      request("/api/orders", {
        token: waiter,
        headers,
        body: { tableIds: [tableId], guestCount: 2 },
      }),
      noParams,
    );
    expect(r1.status).toBe(200);
    const opened = (await r1.json()) as { id: string; version: number };
    const again = await ordersRoute.POST(
      request("/api/orders", {
        token: waiter,
        headers,
        body: { tableIds: [tableId], guestCount: 2 },
      }),
      noParams,
    );
    expect(((await again.json()) as { id: string }).id).toBe(opened.id);

    const add = await itemsRoute.POST(
      request(`/api/orders/${opened.id}/items`, {
        token: waiter,
        body: { version: opened.version, items: [{ productId, quantity: 2 }] },
      }),
      params({ id: opened.id }),
    );
    expect(add.status).toBe(200);
    const added = (await add.json()) as { itemIds: string[]; version: number };

    // Máy khác gửi phiên bản cũ: bị báo xung đột để tải lại
    const stale = await itemsRoute.POST(
      request(`/api/orders/${opened.id}/items`, {
        token: cashier,
        body: { version: opened.version, items: [{ productId }] },
      }),
      params({ id: opened.id }),
    );
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe(
      "VERSION_CONFLICT",
    );

    const sent = await sendRoute.POST(
      request(`/api/orders/${opened.id}/send`, { token: waiter, body: { version: added.version } }),
      params({ id: opened.id }),
    );
    expect(((await sent.json()) as { sent: number }).sent).toBe(1);

    const view = await orderRoute.GET(
      request(`/api/orders/${opened.id}`, { token: cashier }),
      params({ id: opened.id }),
    );
    const body = (await view.json()) as {
      order: { totals: { total: number }; items: { status: string }[] };
    };
    expect(body.order.totals.total).toBe(110000);
    expect(body.order.items[0].status).toBe("SENT");

    const floor = await floorRoute.GET(request("/api/pos/floor", { token: waiter }), noParams);
    const f = (await floor.json()) as { tables: { id: string; orderIds: string[] }[] };
    expect(f.tables.find((t) => t.id === tableId)!.orderIds).toEqual([opened.id]);
  });

  it("T1A.8 thu ngân hủy món đã gửi cần PIN quản lý; phục vụ không có quyền thì bị từ chối", async () => {
    const order = await prisma.order.findFirstOrThrow({
      where: { tables: { some: { tableId } }, status: "OPEN" },
      include: { items: true },
    });
    const itemId = order.items[0].id;
    const url = `/api/orders/${order.id}/items/${itemId}/cancel`;
    const p = params({ id: order.id, itemId });

    const byWaiter = await cancelItemRoute.POST(
      request(url, { token: waiter, body: { reason: "Khách đổi món" } }),
      p,
    );
    expect(byWaiter.status).toBe(403);

    const noPin = await cancelItemRoute.POST(
      request(url, { token: cashier, body: { reason: "Khách đổi món" } }),
      p,
    );
    expect(((await noPin.json()) as { error: { code: string } }).error.code).toBe(
      "APPROVAL_REQUIRED",
    );

    const noReason = await cancelItemRoute.POST(
      request(url, {
        token: cashier,
        body: { reason: "" },
        headers: { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) },
      }),
      p,
    );
    expect(noReason.status).toBe(400);

    const ok = await cancelItemRoute.POST(
      request(url, {
        token: cashier,
        body: { reason: "Khách đổi món" },
        headers: { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) },
      }),
      p,
    );
    expect(ok.status).toBe(200);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "order.item_void", entityId: order.id },
    });
    expect(log.approvedById).toBe(await userId("hoa"));
    expect(await prisma.kitchenTicket.count({ where: { orderId: order.id, kind: "CANCEL" } })).toBe(
      1,
    );
  });
});
