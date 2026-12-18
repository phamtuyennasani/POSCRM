import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { getCatalog } from "@/modules/menu/catalog";
import { SOLD_OUT_MANUAL_UNTIL } from "@/modules/menu/sold-out";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import {
  addItems,
  cancelItem,
  cancelOrder,
  openOrder,
  remindKitchen,
  sendToKitchen,
  serveItem,
} from "@/modules/orders/orders";
import { getOrder } from "@/modules/orders/queries";
import { collectPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { subscribe, type ServerEvent } from "@/modules/realtime/bus";
import { kitchenBoard, kitchenProducts } from "@/modules/kitchen/board";
import { kitchenAction } from "@/modules/kitchen/actions";
import * as boardRoute from "@/app/api/kitchen/route";
import * as hiddenRoute from "@/app/api/kitchen/hidden/route";
import * as itemsRoute from "@/app/api/kitchen/items/route";
import * as soldOutRoute from "@/app/api/menu/products/[id]/sold-out/route";
import * as weightRoute from "@/app/api/orders/[id]/items/[itemId]/weight/route";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  noParams,
  params,
  request,
  resetUser,
  userId,
} from "./helpers";

// 2.3 Màn hình bếp (KE-HOACH 5.2 "Quy tắc màn hình bếp"): T2.7, T2.8, T2.18.

let owner: ReturnType<typeof actorOf>;
let cook: ReturnType<typeof actorOf>;
let cookToken = "";
let cashierToken = "";
let branchId = "";
let cash = "";
let tableId = "";
let saved: Awaited<ReturnType<typeof getSettings>>;
const ids: Record<string, string> = {};

async function itemsOf(orderId: string) {
  return (await kitchenBoard(branchId)).items.filter((i) => i.orderId === orderId);
}

async function sentTakeaway(lines: { productId: string; quantity?: number }[]) {
  const o = await openOrder(owner, { type: "TAKEAWAY" });
  await addItems(owner, o.id, null, lines);
  await sendToKitchen(owner, o.id, null);
  const rows = await prisma.orderItem.findMany({ where: { orderId: o.id } });
  const of = (productId: string) => rows.find((r) => r.productId === productId)!.id;
  return { orderId: o.id, of };
}

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["long", "mai", "hoa"]) await resetUser(u);
  owner = actorOf((await findSession(await loginAs("minh", "chuquan123")))!, {
    deviceName: null,
    ip: null,
    userAgent: null,
    token: null,
  });
  branchId = owner.branchId;
  cookToken = await loginAs("long", "4444");
  cook = actorOf((await findSession(cookToken))!, {
    deviceName: null,
    ip: null,
    userAgent: null,
    token: null,
  });
  cashierToken = await loginAs("mai", "1111");
  saved = await getSettings(branchId);
  await updateSettings(owner, {
    "order.autoSendOnPayment": true,
    "receipt.autoPrint": false,
    "payment.openDrawerOnCash": false,
    "einvoice.provider": "off",
  });
  const station = await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } });
  ids.station = station.id;
  const cat = await createCategory(owner, { name: "Bếp thử", stationId: station.id, active: true });
  const mk = async (name: string, price: number, unit: string, byWeight = false) =>
    (
      await saveProduct(owner, null, {
        name,
        categoryId: cat.id,
        price,
        unit,
        kind: "NORMAL",
        taxRate: "R8",
        byWeight,
        active: true,
      } as never)
    ).id;
  ids.lau = await mk("Bếp lẩu thái", 200_000, "nồi");
  ids.goi = await mk("Bếp gỏi cuốn", 70_000, "phần");
  ids.ca = await mk("Bếp cá chẽm", 450_000, "kg", true);
  ids.bia = await mk("Bếp bia lon", 25_000, "lon");
  const area = await saveArea(owner, null, { name: "Bếp khu thử", active: true });
  await bulkCreateTables(owner, { areaId: area.id, prefix: "BT", start: 1, count: 2, seats: 4 });
  tableId = (await prisma.diningTable.findFirstOrThrow({ where: { areaId: area.id, name: "BT1" } }))
    .id;
  cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  await ensureOpenShift(owner);
});

afterAll(async () => {
  await updateSettings(owner, {
    "order.autoSendOnPayment": saved["order.autoSendOnPayment"],
    "receipt.autoPrint": saved["receipt.autoPrint"],
    "payment.openDrawerOnCash": saved["payment.openDrawerOnCash"],
    "einvoice.provider": saved["einvoice.provider"],
  });
  await prisma.product.updateMany({
    where: { id: { in: Object.values(ids) } },
    data: { soldOutUntil: null, kitchenHidden: false },
  });
});

describe("T2.7 bếp hoàn thành một suất: thu ngân thấy đúng trạng thái", () => {
  it("xong 1/2 rồi xong hết, mang ra; đơn ở thu ngân không đổi phiên bản", async () => {
    const { orderId, of } = await sentTakeaway([{ productId: ids.lau, quantity: 2 }]);
    const id = of(ids.lau);
    const version = (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).version;
    let [row] = await itemsOf(orderId);
    expect(row).toMatchObject({ status: "SENT", pending: 2, toServe: 0, stationId: ids.station });
    expect(row.where).toMatch(/^Mang về/);

    const events: ServerEvent[] = [];
    const off = subscribe((e) => events.push(e));
    await kitchenAction(cook, { action: "start", itemIds: [id] });
    const r = await kitchenAction(cook, { action: "ready", itemIds: [id], quantity: 1 });
    off();
    expect(r).toEqual({ updated: 1, skipped: [] });
    // Thu ngân nhận sự kiện để tải lại đơn
    expect(
      events.some(
        (e) =>
          e.type === "kitchen.items" &&
          (e.data as { orderIds: string[] }).orderIds.includes(orderId),
      ),
    ).toBe(true);

    let line = (await getOrder(branchId, orderId)).items.find((i) => i.id === id)!;
    expect(line).toMatchObject({ status: "PREPARING", readyQty: 1, servedQty: 0 });
    [row] = await itemsOf(orderId);
    expect(row).toMatchObject({ pending: 1, toServe: 1, readyQty: 1 });
    expect(row.startedAt).not.toBeNull();

    await kitchenAction(cook, { action: "ready", itemIds: [id] });
    line = (await getOrder(branchId, orderId)).items.find((i) => i.id === id)!;
    expect(line).toMatchObject({ status: "READY", readyQty: 2 });

    await kitchenAction(cook, { action: "serve", itemIds: [id] });
    line = (await getOrder(branchId, orderId)).items.find((i) => i.id === id)!;
    expect(line).toMatchObject({ status: "SERVED", servedQty: 2 });
    expect(await itemsOf(orderId)).toHaveLength(0);
    // Đổi trạng thái món không tăng phiên bản: thu ngân đang mở đơn không bị báo xung đột
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).version).toBe(
      version,
    );
  });

  it("bấm nhầm xong thì trả về đang làm; thu ngân mang ra trước thì bếp coi như đã xong", async () => {
    const { orderId, of } = await sentTakeaway([
      { productId: ids.goi, quantity: 3 },
      { productId: ids.bia, quantity: 2 },
    ]);
    await kitchenAction(cook, { action: "ready", itemIds: [of(ids.goi)] });
    await kitchenAction(cook, { action: "undo", itemIds: [of(ids.goi)] });
    let row = (await itemsOf(orderId)).find((i) => i.id === of(ids.goi))!;
    expect(row).toMatchObject({ status: "PREPARING", readyQty: 0, pending: 3 });

    await serveItem(owner, orderId, null, of(ids.bia), 1);
    row = (await itemsOf(orderId)).find((i) => i.id === of(ids.bia))!;
    expect(row).toMatchObject({
      status: "PREPARING",
      readyQty: 1,
      servedQty: 1,
      pending: 1,
      toServe: 0,
    });

    // Hai màn cùng bấm một thao tác đã xong: màn sau được báo tải lại
    await kitchenAction(cook, { action: "ready", itemIds: [of(ids.bia)] });
    await expect(kitchenAction(cook, { action: "ready", itemIds: [of(ids.bia)] })).rejects.toThrow(
      /máy khác/,
    );
  });

  it("chỉ người có quyền cập nhật trạng thái món mới xem và bấm được", async () => {
    const res = await boardRoute.GET(request("/api/kitchen", { token: cashierToken }), noParams);
    expect(res.status).toBe(403);
    const ok = await boardRoute.GET(request("/api/kitchen", { token: cookToken }), noParams);
    expect(ok.status).toBe(200);
    const bad = await itemsRoute.POST(
      request("/api/kitchen/items", {
        token: cashierToken,
        body: { action: "start", itemIds: ["0".repeat(26)] },
      }),
      noParams,
    );
    expect(bad.status).toBe(403);
  });
});

describe("T2.8 bếp báo hết món: món bị khóa ở mọi nơi; mở lại thì gọi được", () => {
  it("báo hết giữ tới khi mở lại: thu ngân không gọi được, phần đã gửi vẫn làm", async () => {
    const before = await sentTakeaway([{ productId: ids.lau, quantity: 1 }]);
    const url = `/api/menu/products/${ids.lau}/sold-out`;
    const res = await soldOutRoute.POST(
      request(url, { token: cookToken, body: { soldOut: true, until: "manual" } }),
      params({ id: ids.lau }),
    );
    expect(res.status).toBe(200);
    const p = await prisma.product.findUniqueOrThrow({ where: { id: ids.lau } });
    expect(p.soldOutUntil!.getTime()).toBe(SOLD_OUT_MANUAL_UNTIL.getTime());
    expect(p.soldOutBy).toBe(await userId("long"));

    const o = await openOrder(owner, { type: "TAKEAWAY" });
    await expect(
      addItems(owner, o.id, null, [{ productId: ids.lau, quantity: 1 }]),
    ).rejects.toThrow(/đang hết/);
    const cat = await getCatalog(branchId);
    expect(cat.products.find((x) => x.id === ids.lau)!.soldOut).toBe(true);
    const list = await kitchenProducts(branchId);
    expect(list.find((x) => x.id === ids.lau)).toMatchObject({
      soldOut: true,
      manual: true,
      soldOutBy: "Long",
    });
    // Phần đã gửi bếp trước khi báo hết vẫn hiện để làm tiếp
    expect((await itemsOf(before.orderId))[0]).toMatchObject({ pending: 1 });
    expect((await kitchenBoard(branchId)).soldOutCount).toBeGreaterThan(0);

    const reopen = await soldOutRoute.POST(
      request(url, { token: cookToken, body: { soldOut: false } }),
      params({ id: ids.lau }),
    );
    expect(reopen.status).toBe(200);
    await addItems(owner, o.id, null, [{ productId: ids.lau, quantity: 1 }]);
    const after = await prisma.product.findUniqueOrThrow({ where: { id: ids.lau } });
    expect(after).toMatchObject({ soldOutUntil: null, soldOutAt: null, soldOutBy: null });
  });

  it("mặc định tự mở lại đầu ngày bán hàng mới", async () => {
    await soldOutRoute.POST(
      request(`/api/menu/products/${ids.goi}/sold-out`, {
        token: cookToken,
        body: { soldOut: true },
      }),
      params({ id: ids.goi }),
    );
    const p = await prisma.product.findUniqueOrThrow({ where: { id: ids.goi } });
    expect(p.soldOutUntil!.getTime()).toBeGreaterThan(Date.now());
    expect(p.soldOutUntil!.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3600_000);
    expect((await kitchenProducts(branchId)).find((x) => x.id === ids.goi)!.manual).toBe(false);
    await prisma.product.update({ where: { id: ids.goi }, data: { soldOutUntil: null } });
  });
});

describe("T2.18 đơn đã trả, món theo cân, báo hủy, ẩn món", () => {
  it("đơn mang về trả trước: bếp vẫn làm và mang ra được; đơn tại bàn đã trả thì rời cột chờ mang ra", async () => {
    const o = await openOrder(owner, { type: "TAKEAWAY" });
    await addItems(owner, o.id, null, [{ productId: ids.goi, quantity: 1 }]);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    await collectPayment(owner, o.id, null, {
      methodId: cash,
      amount: order.total,
      buyer: null,
      print: false,
    });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).paymentStatus).toBe(
      "PAID",
    );
    let [row] = await itemsOf(o.id);
    expect(row).toMatchObject({ orderClosed: true, pending: 1 });
    await kitchenAction(cook, { action: "ready", itemIds: [row.id] });
    [row] = await itemsOf(o.id);
    expect(row).toMatchObject({ pending: 0, toServe: 1 });
    await kitchenAction(cook, { action: "serve", itemIds: [row.id] });
    expect(await itemsOf(o.id)).toHaveLength(0);

    const d = await openOrder(owner, { type: "DINE_IN", tableIds: [tableId], guestCount: 2 });
    await addItems(owner, d.id, null, [{ productId: ids.goi, quantity: 1 }]);
    await sendToKitchen(owner, d.id, null);
    const [dine] = await itemsOf(d.id);
    expect(dine.where).toBe("BT1");
    await kitchenAction(cook, { action: "ready", itemIds: [dine.id] });
    expect((await itemsOf(d.id))[0].toServe).toBe(1);
    const dOrder = await prisma.order.findUniqueOrThrow({ where: { id: d.id } });
    await collectPayment(owner, d.id, null, {
      methodId: cash,
      amount: dOrder.total,
      buyer: null,
      print: false,
    });
    // Khách đã trả và rời bàn: món xong không còn chờ mang ra; vẫn ghi bàn theo phiếu bếp
    const [closed] = await itemsOf(d.id);
    expect(closed).toMatchObject({ toServe: 0, where: "BT1" });
  });

  it("món theo cân chưa cân thì chưa báo xong; bếp nhập cân rồi báo xong được", async () => {
    const { orderId, of } = await sentTakeaway([{ productId: ids.ca }]);
    const id = of(ids.ca);
    const r = await kitchenAction(cook, { action: "ready", itemIds: [id] });
    expect(r).toEqual({ updated: 0, skipped: ["Bếp cá chẽm"] });
    expect((await itemsOf(orderId))[0]).toMatchObject({ pendingWeight: true, pending: 1 });

    const res = await weightRoute.POST(
      request(`/api/orders/${orderId}/items/${id}/weight`, {
        token: cookToken,
        body: { weight: "1.35", version: null },
      }),
      params({ id: orderId, itemId: id }),
    );
    expect(res.status).toBe(200);
    await kitchenAction(cook, { action: "ready", itemIds: [id] });
    expect((await itemsOf(orderId))[0]).toMatchObject({
      pendingWeight: false,
      quantity: 1.35,
      pending: 0,
      toServe: 1.35,
    });
  });

  it("hủy một phần hiện báo hủy kèm người hủy, người duyệt; phần còn lại giữ đúng số đã xong", async () => {
    const { orderId, of } = await sentTakeaway([{ productId: ids.goi, quantity: 3 }]);
    const id = of(ids.goi);
    await kitchenAction(cook, { action: "ready", itemIds: [id] });
    await cancelItem(
      owner,
      orderId,
      null,
      id,
      { quantity: 1, reason: "Khách đổi món" },
      {
        id: await userId("hoa"),
        name: "Hòa",
      },
    );
    const board = await kitchenBoard(branchId);
    const c = board.cancels.find(
      (x) => x.items.some((i) => i.name === "Bếp gỏi cuốn") && x.reason === "Khách đổi món",
    )!;
    expect(c).toMatchObject({ by: "Minh", approvedBy: "Hòa", wholeOrder: false });
    expect(c.items).toMatchObject([{ name: "Bếp gỏi cuốn", quantity: 1, stationId: ids.station }]);
    expect(c.where).toMatch(/^Mang về/);
    const left = board.items.find((i) => i.id === id)!;
    expect(left).toMatchObject({ quantity: 2, readyQty: 2, status: "READY", toServe: 2 });
  });

  it("hủy cả đơn gom thành một báo hủy", async () => {
    const { orderId } = await sentTakeaway([
      { productId: ids.goi, quantity: 1 },
      { productId: ids.bia, quantity: 2 },
    ]);
    await cancelOrder(owner, orderId, null, "Khách bỏ về", null);
    const mine = (await kitchenBoard(branchId)).cancels.filter((c) => c.id.startsWith(orderId));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ wholeOrder: true, reason: "Khách bỏ về", by: "Minh" });
    expect(mine[0].items.map((i) => `${i.quantity} ${i.name}`).sort()).toEqual([
      "1 Bếp gỏi cuốn",
      "2 Bếp bia lon",
    ]);
    expect(await itemsOf(orderId)).toHaveLength(0);
  });

  it("thu ngân nhắc món thì màn bếp biết giờ nhắc", async () => {
    const { orderId, of } = await sentTakeaway([{ productId: ids.goi, quantity: 1 }]);
    await remindKitchen(owner, orderId, [of(ids.goi)]);
    expect((await itemsOf(orderId))[0].remindedAt).not.toBeNull();
  });

  it("ẩn món khỏi màn bếp cần quyền sửa thực đơn hoặc PIN quản lý; món ẩn vẫn tính tiền", async () => {
    const { orderId } = await sentTakeaway([
      { productId: ids.bia, quantity: 2 },
      { productId: ids.goi, quantity: 1 },
    ]);
    const body = { productId: ids.bia, hidden: true };
    const denied = await hiddenRoute.POST(
      request("/api/kitchen/hidden", { token: cookToken, body }),
      noParams,
    );
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe("APPROVAL_REQUIRED");
    const ok = await hiddenRoute.POST(
      request("/api/kitchen/hidden", {
        token: cookToken,
        body,
        headers: { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) },
      }),
      noParams,
    );
    expect(ok.status).toBe(200);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "product.kitchen_hide", entityId: ids.bia },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.approvedByName).toBe("Hòa");
    const rows = await itemsOf(orderId);
    expect(rows.map((r) => r.name)).toEqual(["Bếp gỏi cuốn"]);
    const order = await getOrder(branchId, orderId);
    expect(order.items.find((i) => i.productId === ids.bia)!.amount).toBe(50_000);
    expect((await kitchenProducts(branchId)).find((p) => p.id === ids.bia)!.hidden).toBe(true);
    await hiddenRoute.POST(
      request("/api/kitchen/hidden", {
        token: cookToken,
        body: { productId: ids.bia, hidden: false },
        headers: { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) },
      }),
      noParams,
    );
    expect((await itemsOf(orderId)).map((r) => r.name).sort()).toEqual([
      "Bếp bia lon",
      "Bếp gỏi cuốn",
    ]);
  });
});
