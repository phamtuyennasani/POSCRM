import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import {
  addItems,
  cancelItem,
  cancelOrder,
  openOrder,
  sendToKitchen,
  serveItem,
} from "@/modules/orders/orders";
import { mergeOrders, moveTable, splitOrder } from "@/modules/orders/table-ops";
import { collectPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { subscribe, type ServerEvent } from "@/modules/realtime/bus";
import { kitchenAction } from "@/modules/kitchen/actions";
import { listNotices, serveFromNotice } from "@/modules/notifications/notifications";
import { needsAttention } from "@/modules/notifications/shared";
import * as listRoute from "@/app/api/pos/notices/route";
import * as servedRoute from "@/app/api/pos/notices/[id]/served/route";
import * as soldOutRoute from "@/app/api/menu/products/[id]/sold-out/route";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  noParams,
  params,
  request,
  resetUser,
} from "./helpers";

// 2.5.2 Thông báo từ bếp trên thu ngân (KE-HOACH 5.2 "Quy tắc thông báo từ bếp trên thu ngân"): T2.19.

let owner: ReturnType<typeof actorOf>;
let cook: ReturnType<typeof actorOf>;
let cookToken = "";
let cashierToken = "";
let branchId = "";
let cash = "";
let tables: string[] = [];
let saved: Awaited<ReturnType<typeof getSettings>>;
const ids: Record<string, string> = {};

async function sent(
  lines: { productId: string; quantity?: number }[],
  at: { tableId?: string } = {},
) {
  const o = at.tableId
    ? await openOrder(owner, { type: "DINE_IN", tableIds: [at.tableId], guestCount: 2 })
    : await openOrder(owner, { type: "TAKEAWAY" });
  await addItems(owner, o.id, null, lines);
  await sendToKitchen(owner, o.id, null);
  const rows = await prisma.orderItem.findMany({ where: { orderId: o.id } });
  const of = (productId: string) => rows.find((r) => r.productId === productId)!.id;
  return { orderId: o.id, of };
}

const ready = (itemIds: string[], quantity?: number) =>
  kitchenAction(cook, { action: "ready", itemIds, quantity });

/** Thông báo món xong tạo cho đơn này, mới nhất trước. */
async function noticesOf(orderId: string) {
  const mine = await prisma.notification.findMany({ where: { orderId }, select: { id: true } });
  const set = new Set(mine.map((n) => n.id));
  return (await listNotices(branchId)).filter((n) => set.has(n.id));
}

const versionOf = async (id: string) =>
  (await prisma.order.findUniqueOrThrow({ where: { id } })).version;

async function pay(orderId: string) {
  const { total } = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  await collectPayment(owner, orderId, null, {
    methodId: cash,
    amount: total,
    buyer: null,
    print: false,
  });
}

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["long", "mai"]) await resetUser(u);
  const meta = { deviceName: null, ip: null, userAgent: null, token: null };
  owner = actorOf((await findSession(await loginAs("minh", "chuquan123")))!, meta);
  branchId = owner.branchId;
  cookToken = await loginAs("long", "4444");
  cook = actorOf((await findSession(cookToken))!, meta);
  cashierToken = await loginAs("mai", "1111");
  saved = await getSettings(branchId);
  await updateSettings(owner, {
    "order.autoSendOnPayment": true,
    "receipt.autoPrint": false,
    "payment.openDrawerOnCash": false,
    "einvoice.provider": "off",
  });
  const station = await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } });
  const cat = await createCategory(owner, {
    name: "Báo thử",
    stationId: station.id,
    active: true,
  });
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
  ids.bo = await mk("Báo bò lúc lắc", 165_000, "đĩa");
  ids.goi = await mk("Báo gỏi cuốn", 65_000, "đĩa");
  ids.tra = await mk("Báo trà tắc", 20_000, "ly");
  ids.ghe = await mk("Báo ghẹ hấp", 300_000, "đĩa");
  const area = await saveArea(owner, null, { name: "Báo khu thử", active: true });
  await bulkCreateTables(owner, { areaId: area.id, prefix: "TN", start: 1, count: 6, seats: 4 });
  tables = (
    await prisma.diningTable.findMany({ where: { areaId: area.id }, orderBy: { name: "asc" } })
  ).map((t) => t.id);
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
});

describe("T2.19 bếp báo món xong", () => {
  it("mỗi đơn một thông báo cho mỗi lần bấm, ghi bàn, món, khu báo; thu ngân nhận ngay", async () => {
    const a = await sent([{ productId: ids.bo, quantity: 2 }], { tableId: tables[0] });
    const b = await sent([
      { productId: ids.bo, quantity: 1 },
      { productId: ids.goi, quantity: 1 },
      { productId: ids.tra, quantity: 3 },
    ]);
    const events: ServerEvent[] = [];
    const off = subscribe((e) => events.push(e));
    await ready([a.of(ids.bo), b.of(ids.bo), b.of(ids.goi), b.of(ids.tra)]);
    off();
    const created = events.filter((e) => e.type === "notice.created");
    expect(created).toHaveLength(1);
    expect((created[0].data as { ids: string[] }).ids).toHaveLength(2);

    expect(await noticesOf(a.orderId)).toMatchObject([
      {
        kind: "KITCHEN_READY",
        title: "TN1 · 2 Báo bò lúc lắc đã xong",
        body: "Bếp nóng báo xong",
        status: "waiting",
        orderId: a.orderId,
        orderOpen: true,
        movedTo: null,
      },
    ]);
    const [nb] = await noticesOf(b.orderId);
    expect(nb.title).toMatch(/^Mang về #\d+ · 3 món đã xong$/);
    expect(nb.body).toContain("Bếp nóng báo xong: ");
    expect(nb.body).toContain("3 Báo trà tắc");

    // Bắt đầu làm, hoặc bấm xong lại món đã xong, thì không có thông báo
    const c = await sent([{ productId: ids.goi, quantity: 1 }]);
    await kitchenAction(cook, { action: "start", itemIds: [c.of(ids.goi)] });
    expect(await noticesOf(c.orderId)).toHaveLength(0);
    await ready([c.of(ids.goi)]);
    await expect(ready([c.of(ids.goi)])).rejects.toThrow(/máy khác/);
    expect(await noticesOf(c.orderId)).toHaveLength(1);
  });

  it("báo từng suất: mang ra đúng phần của từng thông báo, không đổi phiên bản đơn", async () => {
    const { orderId, of } = await sent([{ productId: ids.bo, quantity: 3 }]);
    const id = of(ids.bo);
    const version = await versionOf(orderId);
    await ready([id], 1);
    await ready([id], 1);
    const [second, first] = await noticesOf(orderId);
    expect([first.status, second.status]).toEqual(["waiting", "waiting"]);

    await serveFromNotice(owner, first.id);
    let item = await prisma.orderItem.findUniqueOrThrow({ where: { id } });
    expect(item).toMatchObject({ status: "PREPARING" });
    expect([Number(item.servedQty), Number(item.readyQty)]).toEqual([1, 2]);
    expect((await noticesOf(orderId)).map((n) => n.status)).toEqual(["waiting", "served"]);
    await expect(serveFromNotice(owner, first.id)).rejects.toThrow(/đã được mang ra/);

    await serveFromNotice(owner, second.id);
    await ready([id]);
    const [third] = await noticesOf(orderId);
    // Mang ra ở nơi khác (màn bếp, đơn trên thu ngân) thì thông báo cũng tự đổi
    await kitchenAction(cook, { action: "serve", itemIds: [id] });
    item = await prisma.orderItem.findUniqueOrThrow({ where: { id } });
    expect(item.status).toBe("SERVED");
    expect((await noticesOf(orderId)).find((n) => n.id === third.id)!.status).toBe("served");
    expect(await versionOf(orderId)).toBe(version);
  });

  it("bếp sửa bấm nhầm rồi báo lại: thông báo cũ không hiện lại chờ mang ra", async () => {
    const { orderId, of } = await sent([{ productId: ids.goi, quantity: 2 }]);
    const id = of(ids.goi);
    await ready([id]);
    await kitchenAction(cook, { action: "undo", itemIds: [id] });
    const [old] = await noticesOf(orderId);
    expect(old.status).toBe("undone");
    expect(needsAttention(old)).toBe(false);
    await expect(serveFromNotice(owner, old.id)).rejects.toThrow(/đổi trạng thái/);
    await ready([id]);
    expect((await noticesOf(orderId)).map((n) => n.status)).toEqual(["waiting", "undone"]);
    await expect(serveFromNotice(owner, old.id)).rejects.toThrow(/đổi trạng thái/);
  });

  it("hủy bớt thì tính theo phần còn lại; hủy hết thì báo món đã hủy", async () => {
    const { orderId, of } = await sent([{ productId: ids.goi, quantity: 3 }]);
    const id = of(ids.goi);
    await ready([id]);
    await cancelItem(owner, orderId, null, id, { quantity: 1, reason: "Khách đổi món" }, null);
    expect((await noticesOf(orderId))[0].status).toBe("waiting");
    await serveItem(owner, orderId, null, id, 2);
    expect((await noticesOf(orderId))[0].status).toBe("served");

    const b = await sent([{ productId: ids.goi, quantity: 1 }]);
    await ready([b.of(ids.goi)]);
    await cancelOrder(owner, b.orderId, null, "Khách bỏ về", null);
    expect((await noticesOf(b.orderId))[0]).toMatchObject({
      status: "cancelled",
      orderOpen: false,
    });
  });

  it("đơn mang về đã trả trước vẫn báo và mang ra được; đơn tại bàn đã trả thì không báo", async () => {
    const t = await sent([{ productId: ids.goi, quantity: 1 }]);
    await pay(t.orderId);
    await ready([t.of(ids.goi)]);
    const [n] = await noticesOf(t.orderId);
    expect(n).toMatchObject({ status: "waiting", orderOpen: false });
    const res = await servedRoute.POST(
      request(`/api/pos/notices/${n.id}/served`, { token: cashierToken, method: "POST" }),
      params({ id: n.id }),
    );
    expect(res.status).toBe(200);
    expect((await noticesOf(t.orderId))[0].status).toBe("served");

    const d = await sent(
      [
        { productId: ids.goi, quantity: 1 },
        { productId: ids.bo, quantity: 1 },
      ],
      { tableId: tables[1] },
    );
    await ready([d.of(ids.goi)]);
    await pay(d.orderId);
    // Đã báo trước khi trả tiền: thôi chờ mang ra. Báo sau khi trả tiền: không có thông báo mới
    await ready([d.of(ids.bo)]);
    expect((await noticesOf(d.orderId)).map((x) => x.status)).toEqual(["closed"]);
  });

  it("chuyển bàn, tách bàn, ghép đơn sau khi báo: chỉ đúng bàn hiện tại và vẫn mang ra được", async () => {
    const a = await sent([{ productId: ids.bo, quantity: 3 }], { tableId: tables[2] });
    const id = a.of(ids.bo);
    await ready([id], 2);
    await moveTable(owner, a.orderId, null, { toTableId: tables[3], notifyKitchen: false });
    expect((await noticesOf(a.orderId))[0]).toMatchObject({
      title: "TN3 · 2 Báo bò lúc lắc đã xong",
      movedTo: "TN4",
      status: "waiting",
    });

    // Tách 2 phần sang bàn khác: phần đã xong đi theo phần tách
    const split = await splitOrder(owner, a.orderId, null, {
      lines: [{ itemId: id, quantity: 2 }],
      target: { kind: "table", tableId: tables[4] },
      guests: 0,
      notifyKitchen: false,
    });
    expect((await noticesOf(a.orderId))[0]).toMatchObject({
      status: "waiting",
      movedTo: "TN5",
      orderId: split.targetOrderId,
      orderOpen: true,
    });

    const c = await sent([{ productId: ids.tra, quantity: 1 }], { tableId: tables[5] });
    await mergeOrders(owner, c.orderId, null, {
      sourceOrderIds: [split.targetOrderId],
      notifyKitchen: false,
    });
    const [n] = await noticesOf(a.orderId);
    expect(n).toMatchObject({ status: "waiting", movedTo: "TN6", orderId: c.orderId });
    await serveFromNotice(owner, n.id);
    const moved = await prisma.orderItem.findFirstOrThrow({ where: { splitFromId: id } });
    expect(moved).toMatchObject({ orderId: c.orderId, status: "SERVED" });
    expect(Number((await prisma.orderItem.findUniqueOrThrow({ where: { id } })).servedQty)).toBe(0);
    expect((await noticesOf(a.orderId))[0].status).toBe("served");
  });

  it("hai máy cùng bấm mang ra: chỉ tính một lần", async () => {
    const { orderId, of } = await sent([{ productId: ids.tra, quantity: 4 }]);
    await ready([of(ids.tra)], 2);
    const [n] = await noticesOf(orderId);
    const r = await Promise.allSettled([serveFromNotice(owner, n.id), serveFromNotice(cook, n.id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const item = await prisma.orderItem.findUniqueOrThrow({ where: { id: of(ids.tra) } });
    expect(Number(item.servedQty)).toBe(2);
  });
});

describe("T2.19 báo hết món, mở bán lại", () => {
  const setSold = async (token: string, body: object) => {
    const res = await soldOutRoute.POST(
      request(`/api/menu/products/${ids.ghe}/sold-out`, { token, body }),
      params({ id: ids.ghe }),
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { noticeId: string | null }).noticeId;
  };
  const find = async (id: string | null) => (await listNotices(branchId)).find((n) => n.id === id)!;

  it("kèm người báo, phần đang chờ, cách mở lại; mở bán lại cũng báo", async () => {
    const a = await sent([{ productId: ids.ghe, quantity: 3 }]);
    await ready([a.of(ids.ghe)], 1);
    const first = await setSold(cookToken, { soldOut: true, until: "manual" });
    let n = await find(first);
    expect(n).toMatchObject({
      kind: "SOLD_OUT",
      title: "Long báo hết Báo ghẹ hấp",
      status: "soldout",
    });
    expect(n.body).toMatch(/Còn 2 phần chờ bếp làm: Mang về #\d+ ×2/);
    expect(n.body).toContain("Giữ tới khi mở bán lại");
    // Báo hết lần nữa khi đang hết (đổi cách mở lại) thì không thêm thông báo
    expect(await setSold(cashierToken, { soldOut: true })).toBeNull();

    const back = await setSold(cashierToken, { soldOut: false });
    expect(await find(back)).toMatchObject({
      kind: "BACK_ON_SALE",
      title: "Mai mở bán lại Báo ghẹ hấp",
      status: "info",
    });
    n = await find(first);
    expect(n.status).toBe("reopened");
    expect(await setSold(cashierToken, { soldOut: false })).toBeNull();

    // Hết lần nữa: chỉ thông báo mới nhất còn "Đang hết"
    const again = await setSold(cashierToken, { soldOut: true });
    expect((await find(again)).status).toBe("soldout");
    expect((await find(again)).body).toContain("Tự mở lại đầu ngày bán hàng mới");
    expect((await find(first)).status).toBe("reopened");
    await setSold(cashierToken, { soldOut: false });
  });

  it("danh sách cần quyền gọi món, chỉ trong ngày bán hàng, tối đa 50, mới nhất trước", async () => {
    const url = "/api/pos/notices";
    expect((await listRoute.GET(request(url, { token: cookToken }), noParams)).status).toBe(403);
    const old = await prisma.notification.create({
      data: {
        branchId,
        kind: "BACK_ON_SALE",
        title: "Hôm kia",
        createdAt: new Date(Date.now() - 48 * 3600_000),
      },
    });
    await prisma.notification.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        branchId,
        kind: "BACK_ON_SALE" as const,
        title: `Thử ${i}`,
      })),
    });
    const res = await listRoute.GET(request(url, { token: cashierToken }), noParams);
    expect(res.status).toBe(200);
    const { notices } = (await res.json()) as { notices: { id: string; at: string }[] };
    expect(notices).toHaveLength(50);
    expect(notices.some((n) => n.id === old.id)).toBe(false);
    const times = notices.map((n) => n.at);
    expect(times).toEqual([...times].sort().reverse());
  });
});
