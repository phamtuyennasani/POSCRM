import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { localParts } from "@/lib/business-day";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct, setListedPrice } from "@/modules/menu/products";
import { getCatalog } from "@/modules/menu/catalog";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { addItems, openOrder, updateItem } from "@/modules/orders/orders";
import { changeOrderType, mergeOrders, moveTable, splitOrder } from "@/modules/orders/table-ops";
import { setItemDiscount, setItemPrice } from "@/modules/orders/discounts";
import { getOrder } from "@/modules/orders/queries";
import { deleteChannel, listChannels, saveChannel } from "@/modules/price-lists/channels";
import {
  deletePriceList,
  listPriceLists,
  priceTable,
  savePriceItems,
  savePriceList,
} from "@/modules/price-lists/price-lists";
import { setOrderPriceList } from "@/modules/price-lists/change";
import { orderPriceInfo } from "@/modules/price-lists/order-pricing";
import * as priceListRoute from "@/app/api/orders/[id]/price-list/route";
import * as listedPriceRoute from "@/app/api/menu/products/[id]/price/route";
import * as adminListsRoute from "@/app/api/admin/price-lists/route";
import { ensureSeed, loginAs, noParams, params, request, resetUser, userId } from "./helpers";

// 2.6 kênh bán, bảng giá (KE-HOACH 5.3): T2.9, T2.20 và quy tắc đi kèm.

let actor: ReturnType<typeof actorOf>;
const ids: Record<string, string> = {};
let hall: string[] = []; // bàn khu thường
let vip: string[] = [];
let channels: Awaited<ReturnType<typeof listChannels>>;
const made: string[] = [];

const order = (tableId: string) =>
  openOrder(actor, { type: "DINE_IN", tableIds: [tableId], guestCount: 2 });
const add = (orderId: string, ...productIds: string[]) =>
  addItems(
    actor,
    orderId,
    null,
    productIds.map((productId) => ({ productId })),
  );
const lines = async (orderId: string) =>
  (await getOrder(actor.branchId, orderId)).items.map((i) => ({
    id: i.id,
    name: i.name,
    price: i.unitPrice,
    listed: i.listedPrice,
    list: i.priceList?.name ?? null,
    qty: i.quantity,
  }));
const total = async (orderId: string) =>
  (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).itemsTotal;

/** Khung giờ tính từ lúc chạy bài: window(-60, 60) đang khớp, window(60, 120) chưa tới giờ. */
function window(from: number, to: number) {
  const p = localParts(new Date());
  const text = (d: number) => {
    const m = (p.hour * 60 + p.minute + d + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  };
  return { timeFrom: text(from), timeTo: text(to) };
}

async function list(
  name: string,
  scope: Partial<Parameters<typeof savePriceList>[2]>,
  prices: Record<string, number>,
) {
  const { id } = await savePriceList(actor, null, { name, ...scope });
  made.push(id);
  await savePriceItems(actor, id, {
    items: Object.entries(prices).map(([targetId, price]) => ({ targetId, price })),
  });
  return id;
}
const rescope = async (id: string, scope: object) => {
  const l = (await listPriceLists(actor.branchId)).find((x) => x.id === id)!;
  await savePriceList(actor, id, { ...l, ...scope });
};

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa", "tuan", "long"]) await resetUser(u);
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  const station = await prisma.station.findFirstOrThrow({
    where: { branchId: actor.branchId, name: "Bếp nóng" },
  });
  const cat = await createCategory(actor, { name: "BG món", stationId: station.id, active: true });
  const mk = async (name: string, price: number, extra: object = {}) =>
    (
      await saveProduct(actor, null, {
        name,
        categoryId: cat.id,
        price,
        kind: "NORMAL",
        ...extra,
      } as never)
    ).id;
  ids.beef = await mk("BG bò", 100_000);
  ids.rice = await mk("BG cơm", 50_000);
  ids.tea = await mk("BG trà", 30_000, {
    variants: [
      { name: "M", price: 30_000 },
      { name: "L", price: 40_000 },
    ],
  });
  const sizes = await prisma.productVariant.findMany({ where: { productId: ids.tea } });
  ids.teaM = sizes.find((v) => v.name === "M")!.id;
  ids.teaL = sizes.find((v) => v.name === "L")!.id;
  ids.combo = await mk("BG combo", 140_000, {
    kind: "COMBO",
    combo: {
      items: [
        { productId: ids.beef, quantity: 1 },
        { productId: ids.rice, quantity: 1 },
      ],
      groups: [],
    },
  });
  const a = await saveArea(actor, null, { name: "BG khu thường", active: true });
  const v = await saveArea(actor, null, { name: "BG phòng VIP", active: true });
  ids.hall = a.id;
  ids.vip = v.id;
  await bulkCreateTables(actor, { areaId: a.id, prefix: "BGA", start: 1, count: 30, seats: 4 });
  await bulkCreateTables(actor, { areaId: v.id, prefix: "BGV", start: 1, count: 20, seats: 8 });
  const tablesOf = async (areaId: string) =>
    (await prisma.diningTable.findMany({ where: { areaId }, orderBy: { sortOrder: "asc" } })).map(
      (t) => t.id,
    );
  hall = await tablesOf(a.id);
  vip = await tablesOf(v.id);
  channels = await listChannels(actor.branchId);
  ids.dineIn = channels.find((c) => c.kind === "DINE_IN")!.id;
  ids.takeaway = channels.find((c) => c.kind === "TAKEAWAY")!.id;
});

afterAll(async () => {
  await prisma.priceList.updateMany({
    where: { id: { in: made } },
    data: { active: false, deletedAt: new Date() },
  });
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "kt:" } },
  });
});

describe("2.6.1 kênh bán", () => {
  it("Tại quán, Mang về có sẵn một lần, không xóa, không ngừng được", async () => {
    const again = await listChannels(actor.branchId);
    expect(again.filter((c) => c.system).map((c) => c.name)).toEqual(["Tại quán", "Mang về"]);
    await expect(deleteChannel(actor, ids.dineIn)).rejects.toThrow("có sẵn");
    await expect(
      saveChannel(actor, ids.dineIn, { name: "Tại quán", active: false }),
    ).rejects.toThrow("chỉ đổi được tên");
  });

  it("kênh app ghi chiết khấu và phí; đang nằm trong bảng giá thì không xóa được", async () => {
    const { id } = await saveChannel(actor, null, {
      name: "BG App",
      commissionBp: 2250,
      feePerOrder: 2000,
    });
    expect((await listChannels(actor.branchId)).find((c) => c.id === id)).toMatchObject({
      kind: "APP",
      commissionBp: 2250,
      feePerOrder: 2000,
      system: false,
    });
    const l = await list("BG giá app", { channelIds: [id] }, { [ids.beef]: 125_000 });
    await expect(deleteChannel(actor, id)).rejects.toThrow('"BG giá app"');
    await deletePriceList(actor, l);
    await deleteChannel(actor, id);
    expect((await listChannels(actor.branchId)).some((c) => c.id === id)).toBe(false);
  });
});

describe("T2.9 bảng giá tự áp", () => {
  it("đúng khu vực: món có giá riêng theo bảng, món khác theo giá niêm yết; gồm cỡ món và combo", async () => {
    const l = await list(
      "BG VIP",
      { areaIds: [ids.vip] },
      { [ids.beef]: 120_000, [ids.teaL]: 48_000, [ids.combo]: 160_000 },
    );
    const a = await order(hall[0]);
    await add(a.id, ids.beef);
    expect(await lines(a.id)).toMatchObject([{ price: 100_000, listed: 100_000, list: null }]);

    const b = await order(vip[0]);
    await addItems(actor, b.id, null, [
      { productId: ids.beef, quantity: 2 },
      { productId: ids.rice },
      { productId: ids.tea, variantId: ids.teaM },
      { productId: ids.tea, variantId: ids.teaL },
      { productId: ids.combo },
    ]);
    const got = await lines(b.id);
    expect(got.map((x) => [x.name, x.price, x.list]).sort()).toEqual(
      [
        ["BG bò", 120_000, "BG VIP"],
        ["BG cơm", 50_000, null],
        ["BG trà (M)", 30_000, null],
        ["BG trà (L)", 48_000, "BG VIP"],
        ["BG combo", 160_000, "BG VIP"],
      ].sort(),
    );
    expect(await total(b.id)).toBe(240_000 + 50_000 + 30_000 + 48_000 + 160_000);
    await deletePriceList(actor, l);
  });

  it("đúng kênh: đơn mang về theo bảng của kênh Mang về, đơn tại bàn thì không", async () => {
    const l = await list("BG mang về", { channelIds: [ids.takeaway] }, { [ids.beef]: 90_000 });
    const t = await openOrder(actor, { type: "TAKEAWAY" });
    await add(t.id, ids.beef);
    expect(await lines(t.id)).toMatchObject([{ price: 90_000, list: "BG mang về" }]);
    const d = await order(hall[1]);
    await add(d.id, ids.beef);
    expect(await lines(d.id)).toMatchObject([{ price: 100_000, list: null }]);
    await deletePriceList(actor, l);
  });

  it("T2.20 đúng khung giờ; hết giờ thì món đã gọi giữ giá, món gọi sau thành dòng riêng", async () => {
    const l = await list(
      "BG giờ vàng",
      { areaIds: [ids.hall], ...window(60, 120) },
      { [ids.beef]: 80_000 },
    );
    const o = await order(hall[2]);
    await add(o.id, ids.beef);
    expect(await lines(o.id)).toMatchObject([{ price: 100_000, list: null }]);
    await rescope(l, window(-60, 60));
    await add(o.id, ids.beef);
    await add(o.id, ids.beef); // cùng giá thì cộng số lượng vào dòng nháp
    await rescope(l, window(60, 120));
    await add(o.id, ids.beef);
    expect((await lines(o.id)).map((x) => [x.price, x.qty]).sort()).toEqual([
      [100_000, 2],
      [80_000, 2],
    ]);
    expect(await total(o.id)).toBe(360_000);
    await deletePriceList(actor, l);
    // Bảng giá đã xóa: món đã gọi vẫn giữ giá và tên bảng giá
    expect((await lines(o.id)).some((x) => x.list === "BG giờ vàng")).toBe(true);
  });

  it("hai bảng cùng khớp: không tự áp, báo phải chọn; chọn trong hai bảng không cần duyệt", async () => {
    const a = await list("BG hai A", { areaIds: [ids.hall] }, { [ids.beef]: 80_000 });
    const b = await list("BG hai B", { areaIds: [ids.hall] }, { [ids.beef]: 85_000 });
    const o = await order(hall[3]);
    await add(o.id, ids.beef);
    expect(await lines(o.id)).toMatchObject([{ price: 100_000, list: null }]);
    const info = await orderPriceInfo(o.id);
    expect(info).toMatchObject({ mode: "AUTO", current: null, needsChoice: true });
    expect(info.lists.filter((x) => !x.mismatch).map((x) => x.name)).toEqual([
      "BG hai A",
      "BG hai B",
    ]);

    // Thu ngân tự chọn, tính lại món đã gọi
    await setOrderPriceList(actor, o.id, null, { choice: b }, null);
    expect(await lines(o.id)).toMatchObject([{ price: 85_000, listed: 100_000, list: "BG hai B" }]);
    await add(o.id, ids.beef);
    expect(await lines(o.id)).toMatchObject([{ price: 85_000, qty: 2 }]);
    // Đổi ý, giữ giá niêm yết, chỉ cho món gọi thêm
    await setOrderPriceList(actor, o.id, null, { choice: "listed", reprice: false }, null);
    expect(await orderPriceInfo(o.id)).toMatchObject({
      mode: "CHOSEN",
      current: null,
      needsChoice: false,
    });
    await add(o.id, ids.beef);
    expect((await lines(o.id)).map((x) => x.price).sort()).toEqual([100_000, 85_000]);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: o.id, action: "order.price_list" },
      orderBy: { id: "asc" },
    });
    expect(log.after).toMatchObject({ bang_gia: "BG hai B" });

    // Một bảng hết khớp: lựa chọn cũ hết hiệu lực, bảng còn lại tự áp
    await setOrderPriceList(actor, o.id, null, { choice: b, reprice: false }, null);
    await rescope(b, window(60, 120));
    expect(await orderPriceInfo(o.id)).toMatchObject({ mode: "AUTO", current: { id: a } });
    await deletePriceList(actor, a);
    await deletePriceList(actor, b);
  });
});

describe("T2.20 giá chốt lúc gọi món", () => {
  it("chuyển bàn, đổi loại đơn, tách, ghép không đổi giá món đã gọi; món gọi sau theo chỗ mới", async () => {
    const l = await list("BG VIP 2", { areaIds: [ids.vip] }, { [ids.beef]: 120_000 });
    const o = await order(hall[4]);
    await addItems(actor, o.id, null, [{ productId: ids.beef, quantity: 3 }]);
    await moveTable(actor, o.id, null, { toTableId: vip[1] });
    expect(await total(o.id)).toBe(300_000);
    await add(o.id, ids.beef);
    expect((await lines(o.id)).map((x) => [x.price, x.qty]).sort()).toEqual([
      [100_000, 3],
      [120_000, 1],
    ]);

    // Tách một phần món giá VIP và giá cũ sang bàn thường: giá đi theo món
    const ls = await lines(o.id);
    const before = await total(o.id);
    const r = await splitOrder(actor, o.id, null, {
      lines: [
        { itemId: ls.find((x) => x.price === 120_000)!.id, quantity: 1 },
        { itemId: ls.find((x) => x.price === 100_000)!.id, quantity: 1 },
      ],
      target: { kind: "table", tableId: hall[5] },
    });
    const part = await lines(r.targetOrderId);
    expect(part.map((x) => [x.price, x.list]).sort()).toEqual([
      [100_000, null],
      [120_000, "BG VIP 2"],
    ]);
    expect((await total(o.id)) + (await total(r.targetOrderId))).toBe(before);

    await mergeOrders(actor, r.targetOrderId, null, { sourceOrderIds: [o.id] });
    expect(await total(r.targetOrderId)).toBe(before);
    await changeOrderType(actor, r.targetOrderId, null, { type: "TAKEAWAY" });
    expect(await total(r.targetOrderId)).toBe(before);
    await deletePriceList(actor, l);
  });

  it("đổi bảng giá tính lại: món sửa giá tay giữ nguyên, giảm giá số tiền không vượt thành tiền, giữ giá niêm yết lúc gọi", async () => {
    const l = await list("BG xả hàng", { areaIds: [ids.vip] }, { [ids.beef]: 10_000 });
    const o = await order(hall[6]);
    await add(o.id, ids.beef, ids.rice);
    const ls = await lines(o.id);
    const beef = ls.find((x) => x.name === "BG bò")!;
    const rice = ls.find((x) => x.name === "BG cơm")!;
    await setItemDiscount(actor, o.id, null, beef.id, discount(30_000), null);
    await setItemPrice(
      actor,
      o.id,
      null,
      rice.id,
      { unitPrice: 45_000, reason: "Khách quen" },
      null,
    );
    // Giá niêm yết đổi sau khi gọi
    await setListedPrice(actor, ids.rice, { price: 55_000 }, null);
    await setListedPrice(actor, ids.beef, { price: 110_000 }, null);
    expect((await lines(o.id)).map((x) => x.price).sort()).toEqual([100_000, 45_000]);

    const r = await setOrderPriceList(actor, o.id, null, { choice: l }, { by: null });
    expect(r.repriced).toBe(1);
    const after = await getOrder(actor.branchId, o.id);
    expect(after.items.find((i) => i.id === beef.id)).toMatchObject({
      unitPrice: 10_000,
      discount: 10_000,
      amount: 0,
    });
    expect(after.items.find((i) => i.id === rice.id)?.unitPrice).toBe(45_000);
    // Về tự động: bò về đúng giá niêm yết lúc gọi (100.000), không phải giá mới 110.000
    await setOrderPriceList(actor, o.id, null, { choice: "auto" }, null);
    expect((await lines(o.id)).find((x) => x.id === beef.id)?.price).toBe(100_000);
    // Gọi thêm món đã sửa giá tay: thành dòng riêng theo giá thực đơn, không theo giá đã sửa
    await add(o.id, ids.rice);
    expect(
      (await lines(o.id))
        .filter((x) => x.name === "BG cơm")
        .map((x) => [x.price, x.qty])
        .sort(),
    ).toEqual([
      [45_000, 1],
      [55_000, 1],
    ]);
    await setListedPrice(actor, ids.rice, { price: 50_000 }, null);
    await setListedPrice(actor, ids.beef, { price: 100_000 }, null);
    await deletePriceList(actor, l);
  });

  it("đã thu một phần thì không đổi sang bảng giá làm tổng thấp hơn số đã thu", async () => {
    const l = await list("BG thấp", { areaIds: [ids.vip] }, { [ids.beef]: 10_000 });
    const o = await order(hall[7]);
    await add(o.id, ids.beef);
    await prisma.order.update({ where: { id: o.id }, data: { paidTotal: 50_000 } });
    await expect(setOrderPriceList(actor, o.id, null, { choice: l }, { by: null })).rejects.toThrow(
      "Khách đã trả",
    );
    expect((await lines(o.id))[0].price).toBe(100_000);
    await prisma.order.update({ where: { id: o.id }, data: { paidTotal: 0 } });
    await deletePriceList(actor, l);
  });
});

const discount = (value: number) => ({ type: "AMOUNT" as const, value, reason: "Món ra chậm" });

describe("T2.20 quyền đổi giá", () => {
  const approval = async (pin: string, user: string) => ({
    "x-approval": JSON.stringify({ userId: await userId(user), pin }),
  });

  it("chọn bảng không khớp: thu ngân, phục vụ phải có PIN quản lý; giữ cho cả đơn và ghi người duyệt", async () => {
    const l = await list("BG riêng VIP", { areaIds: [ids.vip] }, { [ids.beef]: 70_000 });
    const o = await order(hall[8]);
    await add(o.id, ids.beef);
    const mai = await loginAs("mai", "1111");
    const tuan = await loginAs("tuan", "3333", "app");
    const call = (token: string, headers?: Record<string, string>, choice = l) =>
      priceListRoute.POST(
        request(`/api/orders/${o.id}/price-list`, { token, headers, body: { choice } }),
        params({ id: o.id }),
      );
    for (const t of [mai, tuan]) {
      const res = await call(t);
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("APPROVAL_REQUIRED");
    }
    expect((await lines(o.id))[0].price).toBe(100_000);
    // Phục vụ khác không duyệt được
    expect((await call(mai, await approval("3333", "tuan"))).status).toBe(403);
    expect((await call(mai, await approval("2222", "hoa"))).status).toBe(200);
    expect((await lines(o.id))[0].price).toBe(70_000);
    await add(o.id, ids.beef);
    expect(await lines(o.id)).toMatchObject([{ price: 70_000, qty: 2 }]);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: o.id, action: "order.price_list" },
    });
    expect(log.approvedById).toBe(await userId("hoa"));
    expect(log.sensitive).toBe(true);
    // Trả về tự động thì thu ngân làm được ngay
    expect((await call(mai, undefined, "auto")).status).toBe(200);
    expect((await lines(o.id))[0].price).toBe(100_000);
    await deletePriceList(actor, l);
  });

  it("bỏ bảng đang tự áp để về giá niêm yết cũng là đổi giá", async () => {
    const l = await list("BG tự áp", { areaIds: [ids.hall] }, { [ids.beef]: 130_000 });
    const o = await order(hall[9]);
    await add(o.id, ids.beef);
    const mai = await loginAs("mai", "1111");
    const res = await priceListRoute.POST(
      request(`/api/orders/${o.id}/price-list`, { token: mai, body: { choice: "listed" } }),
      params({ id: o.id }),
    );
    expect((await res.json()).error.code).toBe("APPROVAL_REQUIRED");
    expect((await lines(o.id))[0].price).toBe(130_000);
    await deletePriceList(actor, l);
  });

  it("2.6.5 sửa giá niêm yết từ thu ngân: cần PIN quản lý, ghi nhật ký, món đã gọi giữ giá", async () => {
    const o = await order(hall[10]);
    await addItems(actor, o.id, null, [{ productId: ids.tea, variantId: ids.teaL }]);
    const mai = await loginAs("mai", "1111");
    const call = (id: string, body: unknown, headers?: Record<string, string>) =>
      listedPriceRoute.PUT(
        request(`/api/menu/products/${id}/price`, { method: "PUT", token: mai, headers, body }),
        params({ id }),
      );
    const body = { variants: [{ id: ids.teaL, price: 42_000 }] };
    const no = await call(ids.tea, body);
    expect((await no.json()).error.code).toBe("APPROVAL_REQUIRED");
    const pin = await approval("2222", "hoa");
    expect((await call(ids.tea, body, pin)).status).toBe(200);
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: ids.teaL } })).price).toBe(
      42_000,
    );
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: ids.tea, action: "product.price_change" },
      orderBy: { id: "desc" },
    });
    expect(log.before).toEqual({ gia: "M 30.000, L 40.000" });
    expect(log.after).toEqual({ gia: "M 30.000, L 42.000" });
    expect(log.approvedById).toBe(await userId("hoa"));
    expect((await lines(o.id))[0].price).toBe(40_000);
    await addItems(actor, o.id, null, [{ productId: ids.tea, variantId: ids.teaL }]);
    expect((await lines(o.id)).map((x) => x.price).sort()).toEqual([40_000, 42_000]);

    // Món bán theo cỡ không sửa giá chung; cỡ của món khác không nhận
    expect((await call(ids.tea, { price: 1 }, pin)).status).toBe(400);
    expect((await call(ids.beef, { variants: [{ id: ids.teaL, price: 1 }] }, pin)).status).toBe(
      400,
    );
    // Bếp không có quyền gọi món, không sửa được giá
    const long = await loginAs("long", "4444");
    const kitchen = await listedPriceRoute.PUT(
      request(`/api/menu/products/${ids.beef}/price`, {
        method: "PUT",
        token: long,
        headers: pin,
        body: { price: 1 },
      }),
      params({ id: ids.beef }),
    );
    expect(kitchen.status).toBe(403);
  });

  it("thu ngân không vào được trang bảng giá", async () => {
    const mai = await loginAs("mai", "1111");
    const res = await adminListsRoute.GET(
      request("/api/admin/price-lists", { token: mai }),
      noParams,
    );
    expect(res.status).toBe(403);
  });
});

describe("2.6.2, 2.6.3 khai báo, sửa giá", () => {
  it("kiểm tra dữ liệu phạm vi", async () => {
    const save = (o: object) => savePriceList(actor, null, { name: "BG lỗi", ...o });
    await expect(save({ name: " " })).rejects.toThrow("Chưa nhập tên");
    await expect(save({ dateFrom: "2026-12-31", dateTo: "2026-12-01" })).rejects.toThrow("trước");
    await expect(save({ dateFrom: "2026-02-30" })).rejects.toThrow("không hợp lệ");
    await expect(save({ timeFrom: "14:00" })).rejects.toThrow("Nhập đủ giờ");
    await expect(save({ timeFrom: "14:00", timeTo: "14:00" })).rejects.toThrow("khác giờ");
    await expect(save({ areaIds: ["0".repeat(26)] })).rejects.toThrow("khu vực không còn");
    await expect(save({ channelIds: ["0".repeat(26)] })).rejects.toThrow("kênh bán không còn");
  });

  it("lưu ô đã đổi, bỏ giá riêng; nhật ký ghi giá cũ và mới; hai người lưu cùng lúc không trùng dòng", async () => {
    const l = await list("BG sửa giá", { active: false }, { [ids.beef]: 90_000 });
    const r = await savePriceItems(actor, l, {
      items: [
        { targetId: ids.beef, price: 90_000 }, // không đổi
        { targetId: ids.rice, price: 45_000 },
        { targetId: ids.teaL, price: 35_000 },
      ],
    });
    expect(r.changed).toBe(2);
    await savePriceItems(actor, l, { items: [{ targetId: ids.beef, price: null }] });
    const row = (await priceTable(actor.branchId)).filter((x) => x.prices[l] !== undefined);
    expect(row.map((x) => [x.name, x.listed, x.prices[l]]).sort()).toEqual([
      ["BG cơm", 50_000, 45_000],
      ["BG trà (L)", 42_000, 35_000],
    ]);
    const logs = await prisma.auditLog.findMany({
      where: { entityId: l, action: "price_list.prices" },
      orderBy: { id: "asc" },
    });
    expect(logs).toHaveLength(3);
    expect(logs[2].before).toEqual({ gia: "BG bò: 90.000" });
    expect(logs[2].after).toEqual({ gia: "BG bò: giá niêm yết", so_gia: 1 });

    await Promise.all(
      [1, 2, 3].map((n) =>
        savePriceItems(actor, l, { items: [{ targetId: ids.beef, price: n * 1000 }] }),
      ),
    );
    expect(
      await prisma.priceListItem.count({ where: { priceListId: l, targetId: ids.beef } }),
    ).toBe(1);
    await expect(
      savePriceItems(actor, l, { items: [{ targetId: "0".repeat(26), price: 1 }] }),
    ).rejects.toThrow("không còn trong thực đơn");
  });

  it("thực đơn thu ngân có giá của các bảng đang dùng, bảng ngừng dùng thì không", async () => {
    const on = await list("BG đang dùng", { areaIds: [ids.vip] }, { [ids.teaL]: 1_000 });
    const off = await list("BG ngừng", { active: false }, { [ids.teaL]: 2_000 });
    const c = await getCatalog(actor.branchId);
    expect(c.priceLists.find((x) => x.id === on)?.prices).toEqual({ [ids.teaL]: 1_000 });
    expect(c.priceLists.some((x) => x.id === off)).toBe(false);
    await deletePriceList(actor, on);
  });

  it("đổi số lượng dòng nháp giữ giá đã chốt", async () => {
    const l = await list("BG nháp", { areaIds: [ids.hall] }, { [ids.beef]: 80_000 });
    const o = await order(hall[11]);
    const { itemIds } = await add(o.id, ids.beef);
    await deletePriceList(actor, l);
    await updateItem(actor, o.id, null, itemIds[0], { quantity: 3 });
    expect(await total(o.id)).toBe(240_000);
  });
});
