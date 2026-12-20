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
  addCustomItem,
  addItems,
  cancelItem,
  cancelOrder,
  openOrder,
  remindKitchen,
  returnItem,
  sendToKitchen,
  serveItem,
  setWeight,
} from "@/modules/orders/orders";
import { getOrder } from "@/modules/orders/queries";
import { changeOrderType } from "@/modules/orders/table-ops";
import { listKitchenTickets, reprintKitchenTicket } from "@/modules/orders/kitchen";
import { kitchenPrintBlock } from "@/modules/printing/kitchen-print";
import { processOnce } from "@/modules/queue/queue";
import * as reprintRoute from "@/app/api/kitchen-tickets/[id]/reprint/route";
import { collectPayment, printProvisional } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { subscribe, type ServerEvent } from "@/modules/realtime/bus";
import { kitchenBoard, kitchenProducts } from "@/modules/kitchen/board";
import { kitchenAction, setKitchenHidden } from "@/modules/kitchen/actions";
import { listNotices, serveFromNotice } from "@/modules/notifications/notifications";
import * as settingsRoute from "@/app/api/admin/settings/route";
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
    expect(order.items.find((i) => i.productId === ids.bia)).toMatchObject({
      amount: 50_000,
      status: "READY",
      readyQty: 2,
      servedQty: 0,
    });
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

describe("Món lấy trực tiếp", () => {
  it("gửi chung bia ẩn và món nóng, vẫn in đủ, chỉ nhắc giao bia một lần", async () => {
    await setKitchenHidden(owner, ids.bia, true, null);
    try {
      const o = await openOrder(owner, { type: "TAKEAWAY" });
      const lines = await addItems(owner, o.id, null, [
        { productId: ids.bia, quantity: 3 },
        { productId: ids.goi, quantity: 1 },
      ]);
      const [beer, food] = lines.itemIds;
      const key = "drink-" + o.id;
      const r = await sendToKitchen(owner, o.id, null, key);
      expect(await sendToKitchen(owner, o.id, null, key)).toEqual(r);
      expect(r.ticketIds).toHaveLength(1);
      const readBeer = () => prisma.orderItem.findUniqueOrThrow({ where: { id: beer } });
      const row = await readBeer();
      expect(row).toMatchObject({
        status: "READY",
        kitchenTicketId: r.ticketIds[0],
        startedAt: null,
        readyAt: null,
      });
      expect([Number(row.readyQty), Number(row.servedQty)]).toEqual([3, 0]);
      const order = await getOrder(branchId, o.id);
      expect(order.items.find((i) => i.id === food)).toMatchObject({ status: "SENT", readyQty: 0 });
      expect((await itemsOf(o.id)).map((i) => i.id)).toEqual([food]);
      await expect(remindKitchen(owner, o.id, [beer])).rejects.toThrow(/chờ bếp/);
      const notices = async () => (await listNotices(branchId)).filter((n) => n.orderId === o.id);
      const alerts = await notices();
      expect(alerts).toHaveLength(1);
      expect(alerts[0].title).toContain("3 Bếp bia lon");
      expect(alerts[0].status).toBe("waiting");
      await serveItem(owner, o.id, null, beer, 1);
      expect((await notices())[0].status).toBe("waiting");
      await serveFromNotice(owner, alerts[0].id);
      expect(Number((await readBeer()).servedQty)).toBe(3);
      expect((await readBeer()).status).toBe("SERVED");
      expect((await notices())[0].status).toBe("served");
      expect((await getOrder(branchId, o.id)).totals.total).toBe(order.totals.total);
      expect((await itemsOf(o.id))[0].status).toBe("SENT");
    } finally {
      await setKitchenHidden(owner, ids.bia, false, null);
    }
  });

  it("món ẩn chờ cân chỉ sẵn sàng sau khi nhập cân thật", async () => {
    await setKitchenHidden(owner, ids.ca, true, null);
    try {
      const { orderId, of } = await sentTakeaway([{ productId: ids.ca }]);
      const itemId = of(ids.ca);
      expect((await getOrder(branchId, orderId)).items[0]).toMatchObject({
        pendingWeight: true,
        readyQty: 0,
      });
      await expect(serveItem(owner, orderId, null, itemId)).rejects.toThrow(/cân/);
      expect(await prisma.notification.count({ where: { orderId } })).toBe(0);
      await setWeight(owner, orderId, null, itemId, "1.35");
      expect((await getOrder(branchId, orderId)).items[0]).toMatchObject({
        pendingWeight: false,
        status: "READY",
        readyQty: 1.35,
      });
      expect(await prisma.notification.count({ where: { orderId } })).toBe(1);
    } finally {
      await setKitchenHidden(owner, ids.ca, false, null);
    }
  });
});

it("món không gán khu tự chờ mang ra khi trả trước, giao qua chuông không cần phiếu bếp", async () => {
  const cat = await createCategory(owner, { name: "Hàng lấy tại quầy", active: true });
  const p = await prisma.product.create({
    data: {
      branchId,
      code: "BEP-NUOC",
      name: "Nước chai lấy liền",
      categoryId: cat.id,
      price: 10000,
      unit: "chai",
    },
  });
  const { id } = await openOrder(owner, { type: "TAKEAWAY" });
  await addItems(owner, id, null, [{ productId: p.id, quantity: 2 }]);
  const total = (await getOrder(branchId, id)).totals.total;
  await collectPayment(owner, id, null, {
    methodId: cash,
    amount: total,
    buyer: null,
    print: false,
  });
  const row = await prisma.orderItem.findFirstOrThrow({ where: { orderId: id } });
  expect(row).toMatchObject({ stationId: null, kitchenTicketId: null, status: "READY" });
  expect(await itemsOf(id)).toHaveLength(0);
  const notice = (await listNotices(branchId)).find((n) => n.orderId === id)!;
  expect(notice).toMatchObject({ status: "waiting", orderOpen: false });
  await serveFromNotice(owner, notice.id);
  expect((await getOrder(branchId, id)).items[0]).toMatchObject({ status: "SERVED", servedQty: 2 });
});

it("đơn cũ đã ẩn vẫn giao được, không tự xác nhận đã giao hoặc sửa món nóng", async () => {
  const { orderId, of } = await sentTakeaway([
    { productId: ids.bia, quantity: 2 },
    { productId: ids.goi },
  ]);
  // Mô phỏng dữ liệu trước nâng cấp, cờ ẩn đã bật và trạng thái vẫn là SENT.
  await prisma.product.update({ where: { id: ids.bia }, data: { kitchenHidden: true } });
  try {
    const order = await getOrder(branchId, orderId);
    expect(order.items.find((i) => i.id === of(ids.bia))).toMatchObject({
      status: "READY",
      directServe: true,
      readyQty: 2,
      servedQty: 0,
    });
    expect(order.items.find((i) => i.id === of(ids.goi))).toMatchObject({
      status: "SENT",
      directServe: false,
    });
    await expect(remindKitchen(owner, orderId, [of(ids.bia)])).rejects.toThrow(/chờ bếp/);
    await serveItem(owner, orderId, null, of(ids.bia));
    expect(
      (await getOrder(branchId, orderId)).items.find((i) => i.id === of(ids.bia)),
    ).toMatchObject({ status: "SERVED", servedQty: 2 });
  } finally {
    await setKitchenHidden(owner, ids.bia, false, null);
  }
});

it("khách trả hết nước trước khi bấm giao thì chuông ngừng nhắc, không thể giao lại", async () => {
  await setKitchenHidden(owner, ids.bia, true, null);
  try {
    const { orderId, of } = await sentTakeaway([{ productId: ids.bia, quantity: 2 }]);
    const notice = async () => (await listNotices(branchId)).find((n) => n.orderId === orderId)!;
    expect((await notice()).status).toBe("waiting");
    await returnItem(owner, orderId, null, of(ids.bia), 1);
    expect((await notice()).status).toBe("waiting");
    await returnItem(owner, orderId, null, of(ids.bia), 1);
    const returned = await notice();
    expect(returned.status).toBe("returned");
    await expect(serveFromNotice(owner, returned.id)).rejects.toThrow();
    await expect(serveItem(owner, orderId, null, of(ids.bia))).rejects.toThrow(/trả hết/);
    expect((await getOrder(branchId, orderId)).items[0]).toMatchObject({
      returnedQty: 2,
      servedQty: 0,
      amount: 0,
    });
  } finally {
    await setKitchenHidden(owner, ids.bia, false, null);
  }
});

it("trong combo chỉ đồ uống ẩn chờ lấy ngay, món ăn vẫn chờ bếp", async () => {
  const drink = await prisma.product.findUniqueOrThrow({ where: { id: ids.bia } });
  const combo = await prisma.product.create({
    data: {
      code: "BEP-COMBO",
      name: "Gỏi kèm đồ uống",
      categoryId: drink.categoryId,
      branchId,
      kind: "COMBO",
      price: 100000,
      comboItems: {
        create: [
          { productId: ids.bia, quantity: 2 },
          { productId: ids.goi, quantity: 1 },
        ],
      },
    },
  });
  await setKitchenHidden(owner, ids.bia, true, null);
  try {
    const { orderId, of } = await sentTakeaway([{ productId: combo.id }]);
    const [parent] = (await getOrder(branchId, orderId)).items;
    expect(parent).toMatchObject({ status: "SENT", directServe: false, amount: 100000 });
    expect(parent.children.find((i) => i.productId === ids.bia)).toMatchObject({
      directServe: true,
      status: "READY",
      readyQty: 2,
    });
    expect((await itemsOf(orderId)).map((i) => i.id)).toEqual([of(ids.goi)]);
    const notice = (await listNotices(branchId)).find((n) => n.orderId === orderId)!;
    await serveFromNotice(owner, notice.id);
    const [after] = (await getOrder(branchId, orderId)).items;
    expect(after.children.find((i) => i.productId === ids.bia)).toMatchObject({
      status: "SERVED",
      servedQty: 2,
    });
    expect(after.children.find((i) => i.productId === ids.goi)?.status).toBe("SENT");
  } finally {
    await setKitchenHidden(owner, ids.bia, false, null);
  }
});

describe("Bật, tắt màn hình bếp theo chi nhánh", () => {
  const toggle = (enabled: boolean) => updateSettings(owner, { "kitchen.screenEnabled": enabled });

  it("chỉ người có quyền hệ thống được tắt, không ảnh hưởng chi nhánh khác", async () => {
    const denied = await settingsRoute.PUT(
      request("/api/admin/settings", {
        method: "PUT",
        token: cashierToken,
        body: { "kitchen.screenEnabled": false },
      }),
      noParams,
    );
    expect(denied.status).toBe(403);
    expect((await getSettings(branchId))["kitchen.screenEnabled"]).toBe(true);
    const other = await prisma.branch.create({
      data: { name: "Bếp chi nhánh khác", code: "BEPTEST" },
    });
    try {
      await toggle(false);
      expect((await getSettings(other.id))["kitchen.screenEnabled"]).toBe(true);
      expect((await kitchenBoard(other.id)).items).toEqual([]);
    } finally {
      await toggle(true);
      await prisma.branch.delete({ where: { id: other.id } });
    }
  });

  it("tắt tự chốt thì phải chốt thủ công trước khi thu đủ, không ghi tiền khi bị chặn", async () => {
    const o = await openOrder(owner, { type: "TAKEAWAY" });
    await addItems(owner, o.id, null, [{ productId: ids.goi, quantity: 1 }]);
    const { total } = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    const pay = () =>
      collectPayment(owner, o.id, null, {
        methodId: cash,
        amount: total,
        buyer: null,
        print: false,
      });
    try {
      await updateSettings(owner, {
        "kitchen.screenEnabled": false,
        "order.autoSendOnPayment": false,
      });
      await expect(pay()).rejects.toThrow(/Chốt món/);
      expect(await prisma.payment.count({ where: { orderId: o.id } })).toBe(0);
      await sendToKitchen(owner, o.id, null);
      await pay();
      expect(await getOrder(branchId, o.id)).toMatchObject({
        paymentStatus: "PAID",
        totals: { paidTotal: total },
      });
    } finally {
      await updateSettings(owner, {
        "kitchen.screenEnabled": true,
        "order.autoSendOnPayment": true,
      });
    }
  });

  it("ngừng cả phiên bếp đang mở, thu ngân vẫn cân và giao món, giữ phần đã xong", async () => {
    expect(saved["kitchen.screenEnabled"]).toBe(true);
    const { orderId, of } = await sentTakeaway([
      { productId: ids.lau, quantity: 2 },
      { productId: ids.ca },
    ]);
    const id = of(ids.lau);
    await kitchenAction(cook, { action: "ready", itemIds: [id], quantity: 1 });
    const before = await getOrder(branchId, orderId);
    const events: ServerEvent[] = [];
    const unsubscribe = subscribe((e) => {
      if (e.type === "kitchen.screen") events.push(e);
    });
    try {
      await toggle(false);
      await toggle(false);
      expect(events).toMatchObject([{ branchId, data: { kitchenScreenEnabled: false } }]);
      expect(
        (await boardRoute.GET(request("/api/kitchen", { token: cookToken }), noParams)).status,
      ).toBe(403);
      const start = await itemsRoute.POST(
        request("/api/kitchen/items", {
          token: cookToken,
          body: { action: "ready", itemIds: [id] },
        }),
        noParams,
      );
      expect(start.status).toBe(403);
      await expect(kitchenProducts(branchId)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(setKitchenHidden(owner, ids.lau, true, null)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const after = await getOrder(branchId, orderId);
      expect(after).toMatchObject({ version: before.version, totals: before.totals });
      expect(after.items.find((i) => i.id === id)).toMatchObject({
        manualServe: true,
        status: "PREPARING",
        readyQty: 1,
        servedQty: 0,
      });
      const fish = of(ids.ca);
      await expect(serveItem(owner, orderId, null, fish)).rejects.toThrow(/nhập cân/);
      const weigh = (token: string) =>
        weightRoute.POST(
          request(`/api/orders/${orderId}/items/${fish}/weight`, {
            token,
            body: { weight: "1.35", version: null },
          }),
          params({ id: orderId, itemId: fish }),
        );
      expect((await weigh(cookToken)).status).toBe(403);
      expect((await weigh(cashierToken)).status).toBe(200);
      await serveItem(owner, orderId, null, fish);
    } finally {
      unsubscribe();
      await toggle(true);
    }
    expect(await itemsOf(orderId)).toMatchObject([{ id, pending: 1, toServe: 1 }]);
  });

  it("phiếu lúc tắt không tạo báo xong, không hiện lại dù cùng đơn có món mới", async () => {
    const o = await openOrder(owner, { type: "TAKEAWAY" });
    const {
      itemIds: [id],
    } = await addItems(owner, o.id, null, [{ productId: ids.lau, quantity: 3 }]);
    try {
      await toggle(false);
      const sent = await sendToKitchen(owner, o.id, null);
      expect(sent.ticketIds).toHaveLength(1);
      expect(
        await prisma.kitchenTicket.findUniqueOrThrow({ where: { id: sent.ticketIds[0] } }),
      ).toMatchObject({ stationId: ids.station, kind: "ORDER", lines: { screenEnabled: false } });
      expect((await listNotices(branchId)).some((n) => n.orderId === o.id)).toBe(false);
      await expect(remindKitchen(owner, o.id, [id])).rejects.toThrow(/chờ bếp/);
      await cancelItem(owner, o.id, null, id, { quantity: 1, reason: "Đổi số phần" }, null);
    } finally {
      await toggle(true);
    }
    const {
      itemIds: [newId],
    } = await addItems(owner, o.id, null, [{ productId: ids.goi, quantity: 1 }]);
    await sendToKitchen(owner, o.id, null);
    const order = await getOrder(branchId, o.id);
    expect(order.items.find((i) => i.id === id)).toMatchObject({
      manualServe: true,
      directServe: false,
      readyQty: 0,
      servedQty: 0,
    });
    expect(order.items.find((i) => i.id === newId)?.manualServe).toBe(false);
    const board = await kitchenBoard(branchId);
    expect(board.items.filter((i) => i.orderId === o.id).map((i) => i.id)).toEqual([newId]);
    expect(board.cancels.some((c) => c.reason === "Đổi số phần")).toBe(false);
    await expect(kitchenAction(cook, { action: "ready", itemIds: [id] })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await serveItem(owner, o.id, null, id);
    expect((await getOrder(branchId, o.id)).items.find((i) => i.id === id)).toMatchObject({
      status: "SERVED",
      servedQty: 2,
    });
  });

  it("tự chốt khi thu tiền mang về, chỉ tạo một phiếu và không đẩy ngược lên bếp", async () => {
    const o = await openOrder(owner, { type: "TAKEAWAY" });
    await addItems(owner, o.id, null, [{ productId: ids.lau, quantity: 1 }]);
    const { total } = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    try {
      await toggle(false);
      await collectPayment(owner, o.id, null, {
        methodId: cash,
        amount: total,
        buyer: null,
        print: false,
      });
    } finally {
      await toggle(true);
    }
    expect(await getOrder(branchId, o.id)).toMatchObject({
      paymentStatus: "PAID",
      totals: { paidTotal: total },
    });
    expect(await prisma.kitchenTicket.count({ where: { orderId: o.id, kind: "ORDER" } })).toBe(1);
    expect(await itemsOf(o.id)).toHaveLength(0);
  });
});

describe("In phiếu bếp toàn quán", () => {
  const toggle = (enabled: boolean) => updateSettings(owner, { "kitchen.printEnabled": enabled });

  it("chỉ chủ quán có quyền hệ thống được đổi, chỉ báo cho chi nhánh khi giá trị thay đổi", async () => {
    const denied = await settingsRoute.PUT(
      request("/api/admin/settings", {
        method: "PUT",
        token: cashierToken,
        body: { "kitchen.printEnabled": false },
      }),
      noParams,
    );
    expect(denied.status).toBe(403);
    expect((await getSettings(branchId))["kitchen.printEnabled"]).toBe(true);
    const other = await prisma.branch.create({ data: { name: "Quán dùng giấy", code: "BEPIN" } });
    const events: ServerEvent[] = [];
    const off = subscribe((event) => {
      if (event.type === "kitchen.print") events.push(event);
    });
    try {
      await toggle(false);
      await toggle(false);
      expect((await getSettings(other.id))["kitchen.printEnabled"]).toBe(true);
      expect(events).toMatchObject([{ branchId, data: { kitchenPrintEnabled: false } }]);
    } finally {
      off();
      await toggle(true);
      await prisma.branch.delete({ where: { id: other.id } });
    }
  });

  it("tắt in mọi khu vẫn lưu phiếu, nhắc món, hủy và báo bàn trên màn bếp, bật lại giữ máy in", async () => {
    const stations = () =>
      prisma.station.findMany({
        where: { branchId },
        orderBy: { id: "asc" },
        select: {
          id: true,
          name: true,
          printerId: true,
          backupPrinterId: true,
          copies: true,
          oneItemPerTicket: true,
        },
      });
    const before = await stations();
    const cold = before.find((s) => s.name === "Bếp lạnh")!;
    expect(cold.printerId).toBeTruthy();
    const table = await prisma.diningTable.findFirstOrThrow({ where: { branchId, name: "BT2" } });
    const { id } = await openOrder(owner, { type: "DINE_IN", tableIds: [table.id], guestCount: 2 });
    const {
      itemIds: [hot],
    } = await addItems(owner, id, null, [{ productId: ids.lau, quantity: 2 }]);
    await addCustomItem(
      owner,
      id,
      { name: "Gỏi bếp lạnh", price: 60000, stationId: cold.id, quantity: 1 },
      null,
    );
    const jobs = () => prisma.outboxJob.count({ where: { branchId, type: "print" } });
    const initial = await jobs();
    try {
      await toggle(false);
      await sendToKitchen(owner, id, null);
      expect(await itemsOf(id)).toHaveLength(2);
      await remindKitchen(owner, id, [hot]);
      expect((await itemsOf(id)).find((i) => i.id === hot)?.remindedAt).toBeTruthy();
      await cancelItem(owner, id, null, hot, { quantity: 1, reason: "Giảm một nồi" }, null);
      await changeOrderType(owner, id, null, { type: "TAKEAWAY", notifyKitchen: true });
      const board = await kitchenBoard(branchId);
      expect(board.cancels.some((c) => c.reason === "Giảm một nồi")).toBe(true);
      expect(board.notices.some((n) => n.message.includes(table.name))).toBe(true);
      const tickets = await listKitchenTickets(branchId, id);
      expect(
        tickets
          .filter((t) => t.kind === "ORDER")
          .map((t) => t.station)
          .sort(),
      ).toEqual(["Bếp lạnh", "Bếp nóng"]);
      expect(tickets.map((t) => t.kind)).toEqual(
        expect.arrayContaining(["REMIND", "CANCEL", "NOTICE"]),
      );
      expect(
        tickets.every(
          (t) => t.screenEnabled && !t.printEnabled && t.print === null && t.hasPrinter,
        ),
      ).toBe(true);
      for (const token of [cashierToken, cookToken]) {
        const ticketId = tickets[0].id;
        const denied = await reprintRoute.POST(
          request(`/api/kitchen-tickets/${ticketId}/reprint`, { token, body: {} }),
          params({ id: ticketId }),
        );
        expect(denied.status).toBe(422);
      }
      expect(await jobs()).toBe(initial);
    } finally {
      await toggle(true);
    }
    expect(await stations()).toEqual(before);
    expect(await jobs()).toBe(initial);
    const [ticket] = await listKitchenTickets(branchId, id);
    expect(ticket).toMatchObject({ printEnabled: false, print: null });
    await reprintKitchenTicket(branchId, ticket.id);
    expect(await jobs()).toBe(initial + 1);
    await addItems(owner, id, null, [{ productId: ids.goi }]);
    await sendToKitchen(owner, id, null);
    expect(await jobs()).toBe(initial + 2);
  });

  it("tắt cả màn hình và in bếp vẫn chốt món và in tạm tính, hóa đơn trên máy dùng chung", async () => {
    const { id } = await openOrder(owner, { type: "TAKEAWAY" });
    const station = await prisma.station.findUniqueOrThrow({ where: { id: ids.station } });
    try {
      await updateSettings(owner, {
        "kitchen.printEnabled": false,
        "kitchen.screenEnabled": false,
        "order.autoSendOnProvisional": true,
      });
      await addItems(owner, id, null, [{ productId: ids.goi }]);
      await printProvisional(owner, id, null);
      await addItems(owner, id, null, [{ productId: ids.lau }]);
      const { total } = await prisma.order.findUniqueOrThrow({ where: { id } });
      await collectPayment(owner, id, null, {
        methodId: cash,
        amount: total,
        buyer: null,
        print: true,
      });
      const tickets = await listKitchenTickets(branchId, id);
      expect(tickets).toHaveLength(2);
      expect(tickets.every((t) => !t.printEnabled && !t.screenEnabled && !t.print)).toBe(true);
      expect((await getOrder(branchId, id)).paymentStatus).toBe("PAID");
      for (const dedupeKey of [`print:provisional:${id}:1`, `print:receipt:${id}`]) {
        const job = await prisma.outboxJob.findUniqueOrThrow({ where: { dedupeKey } });
        expect(job.payload).toMatchObject({ printerId: station.printerId });
        expect(await kitchenPrintBlock(job)).toBeNull();
      }
    } finally {
      await updateSettings(owner, {
        "kitchen.printEnabled": true,
        "kitchen.screenEnabled": true,
        "order.autoSendOnProvisional": saved["order.autoSendOnProvisional"],
      });
    }
  });

  it("không in lại lệnh đang chờ, kể cả qua máy dự phòng và sau khi bật lại", async () => {
    const { orderId } = await sentTakeaway([{ productId: ids.goi }]);
    const [ticket] = await prisma.kitchenTicket.findMany({ where: { orderId } });
    const { jobId } = await reprintKitchenTicket(branchId, ticket.id);
    const original = await prisma.outboxJob.findUniqueOrThrow({
      where: { id: ticket.printJobId! },
    });
    const retry = await prisma.outboxJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(await kitchenPrintBlock(original)).toBeNull();
    expect(await kitchenPrintBlock(retry)).toBeNull();
    try {
      await toggle(false);
      expect(await kitchenPrintBlock(original)).toMatch(/tắt in phiếu bếp/);
      expect(await kitchenPrintBlock(retry)).toMatch(/tắt in phiếu bếp/);
      await expect(reprintKitchenTicket(branchId, ticket.id)).rejects.toMatchObject({
        code: "RULE_VIOLATION",
      });
    } finally {
      await toggle(true);
    }
    // Đưa riêng hai lệnh này lên đầu hàng đợi, dù tập kiểm thử khác cũng đã tạo lệnh in.
    await prisma.outboxJob.updateMany({
      where: { id: { in: [original.id, retry.id] } },
      data: { status: "RETRYING", attempts: 1, runAt: new Date("2001-01-01T00:00:00Z") },
    });
    expect(await processOnce(2)).toBe(2);
    const skipped = await prisma.outboxJob.findMany({
      where: { id: { in: [original.id, retry.id] } },
    });
    for (const job of skipped)
      expect(job.result).toMatchObject({ skipped: expect.stringContaining("Lệnh cũ") });
    expect((await listKitchenTickets(branchId, orderId))[0].print?.status).toBe("SKIPPED");
    const fresh = await reprintKitchenTicket(branchId, ticket.id);
    expect(
      await kitchenPrintBlock(
        await prisma.outboxJob.findUniqueOrThrow({ where: { id: fresh.jobId } }),
      ),
    ).toBeNull();
  });
});
