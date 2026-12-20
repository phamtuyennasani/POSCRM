import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct, setSoldOut } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveModifierGroup } from "@/modules/menu/options";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import {
  addItems,
  cancelItem,
  cancelOrder,
  openOrder,
  paymentBlockers,
  removeDraftItem,
  returnItem,
  sendToKitchen,
  setWeight,
  updateItem,
} from "@/modules/orders/orders";
import { getOrder, getFloor } from "@/modules/orders/queries";
import { saveDefaultItems } from "@/modules/orders/config";
import { updateSettings } from "@/modules/settings/settings";
import { ensureSeed, loginAs } from "./helpers";

let actor: ReturnType<typeof actorOf>;
const ids: Record<string, string> = {};
let tables: string[] = [];
let n = 0;
const key = () => `test-key-${Date.now()}-${++n}`;

async function newOrder(tableIndex: number, guestCount = 2) {
  return openOrder(actor, { type: "DINE_IN", tableIds: [tables[tableIndex]], guestCount });
}

beforeAll(async () => {
  await ensureSeed();
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  const stations = await prisma.station.findMany({ where: { branchId: actor.branchId } });
  const hot = stations.find((x) => x.name === "Bếp nóng")!;
  const cold = stations.find((x) => x.name === "Bếp lạnh")!;
  const bar = stations.find((x) => x.name === "Quầy bar")!;
  ids.hot = hot.id;
  ids.cold = cold.id;
  ids.bar = bar.id;
  const food = await createCategory(actor, { name: "ĐH món ăn", stationId: hot.id, active: true });
  const salad = await createCategory(actor, { name: "ĐH gỏi", stationId: cold.id, active: true });
  const drink = await createCategory(actor, {
    name: "ĐH đồ uống",
    stationId: bar.id,
    active: true,
  });
  const bottled = await createCategory(actor, {
    name: "ĐH bia nước",
    stationId: bar.id,
    active: true,
  });
  const sugar = await saveModifierGroup(actor, null, {
    name: "ĐH mức đường",
    minSelect: 1,
    maxSelect: 1,
    allowQuantity: false,
    active: true,
    modifiers: [
      { name: "Ngọt", price: 0, active: true },
      { name: "Ít ngọt", price: 0, active: true },
    ],
    categoryIds: [drink.id],
  });
  const topping = await saveModifierGroup(actor, null, {
    name: "ĐH thêm",
    minSelect: 0,
    maxSelect: 0,
    allowQuantity: true,
    active: true,
    modifiers: [{ name: "Trứng", price: 5000, active: true }],
    categoryIds: [food.id],
  });
  const mods = await prisma.modifier.findMany({
    where: { groupId: { in: [sugar.id, topping.id] } },
  });
  ids.sweet = mods.find((m) => m.name === "Ngọt")!.id;
  ids.egg = mods.find((m) => m.name === "Trứng")!.id;
  const mk = async (name: string, categoryId: string, price: number, extra: object = {}) =>
    (
      await saveProduct(actor, null, {
        name,
        categoryId,
        price,
        unit: "phần",
        kind: "NORMAL",
        taxRate: "DEFAULT",
        active: true,
        ...extra,
      } as never)
    ).id;
  ids.beef = await mk("ĐH bò lúc lắc", food.id, 165000);
  ids.rice = await mk("ĐH cơm chiên", food.id, 95000);
  ids.roll = await mk("ĐH gỏi cuốn", salad.id, 65000);
  ids.tea = await mk("ĐH trà đào", drink.id, 45000);
  ids.fish = await mk("ĐH cá hấp", food.id, 450000, { byWeight: true, unit: "kg" });
  ids.beer = await mk("ĐH bia", bottled.id, 25000, { alcoholTobacco: true });
  ids.towel = await mk("ĐH khăn lạnh", bottled.id, 3000);
  const combo = await saveProduct(actor, null, {
    name: "ĐH combo trưa",
    categoryId: food.id,
    price: 129000,
    unit: "set",
    kind: "COMBO",
    taxRate: "DEFAULT",
    active: true,
    combo: {
      items: [{ productId: ids.roll, quantity: 1 }],
      groups: [
        {
          name: "Món chính",
          minSelect: 1,
          maxSelect: 1,
          items: [
            { productId: ids.beef, extraPrice: 20000 },
            { productId: ids.rice, extraPrice: 0 },
          ],
        },
      ],
    },
  } as never);
  ids.combo = combo.id;
  const full = await prisma.product.findUniqueOrThrow({
    where: { id: combo.id },
    include: { comboGroups: true },
  });
  ids.comboGroup = full.comboGroups[0].id;
  const area = await saveArea(actor, null, { name: "ĐH khu thử", active: true });
  await bulkCreateTables(actor, { areaId: area.id, prefix: "ĐH", start: 1, count: 13, seats: 4 });
  tables = (
    await prisma.diningTable.findMany({ where: { areaId: area.id }, orderBy: { sortOrder: "asc" } })
  ).map((t) => t.id);
});

// Phiếu bếp tạo trong kiểm thử nằm chờ trong hàng đợi in: dọn đi để kiểm thử hàng đợi khác không bị lẫn
afterAll(async () => {
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "kt:" } },
  });
});

describe("1A.4 lõi đơn hàng", () => {
  it("mở đơn có mã, ngày bán hàng; bàn đang có khách thì không mở đơn thứ hai", async () => {
    const o = await newOrder(0, 3);
    expect(o.code).toMatch(/^DH-\d{6}$/);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.guestCount).toBe(3);
    expect(view.businessDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(newOrder(0)).rejects.toMatchObject({ code: "CONFLICT" });
    const floor = await getFloor(actor.branchId);
    expect(floor.tables.find((t) => t.id === tables[0])!.orderIds).toEqual([o.id]);
  });

  it("cùng món cùng lựa chọn thì cộng số lượng, khác lựa chọn thành dòng riêng; topping có số lượng", async () => {
    const o = await newOrder(1);
    await addItems(actor, o.id, null, [{ productId: ids.beef, quantity: 1 }]);
    await addItems(actor, o.id, null, [{ productId: ids.beef, quantity: 2 }]);
    await addItems(actor, o.id, null, [
      { productId: ids.beef, quantity: 1, modifiers: [{ modifierId: ids.egg, quantity: 2 }] },
    ]);
    await addItems(actor, o.id, null, [{ productId: ids.beef, quantity: 1, note: "Ít cay" }]);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items.map((i) => [i.quantity, i.modifierTotal, i.note])).toEqual([
      [3, 0, null],
      [1, 10000, null],
      [1, 0, "Ít cay"],
    ]);
    expect(view.totals.itemsTotal).toBe(165000 * 5 + 10000);
  });

  it("lựa chọn bắt buộc phải chọn; món hết không thêm được, qua giờ tự mở lại (T1A.12)", async () => {
    const o = await newOrder(2);
    await expect(addItems(actor, o.id, null, [{ productId: ids.tea }])).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await addItems(actor, o.id, null, [
      { productId: ids.tea, modifiers: [{ modifierId: ids.sweet, quantity: 1 }] },
    ]);
    await setSoldOut(actor, ids.rice, true);
    await expect(addItems(actor, o.id, null, [{ productId: ids.rice }])).rejects.toMatchObject({
      code: "RULE_VIOLATION",
    });
    // Giờ mở lại đã qua: món bán lại được mà không cần ai bật
    await prisma.product.update({
      where: { id: ids.rice },
      data: { soldOutUntil: new Date(Date.now() - 1000) },
    });
    await addItems(actor, o.id, null, [{ productId: ids.rice }]);
  });

  it("T1A.3 combo tùy chọn chọn thiếu hoặc thừa bị từ chối; T1A.7 món con về đúng khu; T1A.2 tổng bằng giá combo", async () => {
    const o = await newOrder(3);
    await expect(addItems(actor, o.id, null, [{ productId: ids.combo }])).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      addItems(actor, o.id, null, [
        {
          productId: ids.combo,
          comboSelections: [
            { groupId: ids.comboGroup, items: [{ productId: ids.beef }, { productId: ids.rice }] },
          ],
        },
      ]),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await addItems(actor, o.id, null, [
      {
        productId: ids.combo,
        comboSelections: [{ groupId: ids.comboGroup, items: [{ productId: ids.rice }] }],
      },
    ]);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items).toHaveLength(1);
    const combo = view.items[0];
    expect(combo.children.map((c) => [c.name, c.unitPrice])).toEqual([
      ["ĐH gỏi cuốn", 0],
      ["ĐH cơm chiên", 0],
    ]);
    expect(view.totals.itemsTotal).toBe(129000);
    const children = await prisma.orderItem.findMany({ where: { parentId: combo.id } });
    expect(children.find((c) => c.name === "ĐH gỏi cuốn")!.stationId).toBe(ids.cold);
    expect(children.find((c) => c.name === "ĐH cơm chiên")!.stationId).toBe(ids.hot);
    // Chọn món có phụ thu đổi món: cộng vào dòng combo
    await addItems(actor, o.id, null, [
      {
        productId: ids.combo,
        comboSelections: [{ groupId: ids.comboGroup, items: [{ productId: ids.beef }] }],
      },
    ]);
    expect((await getOrder(actor.branchId, o.id)).totals.itemsTotal).toBe(129000 * 2 + 20000);
  });

  it("T1A.4 đổi giá thực đơn sau khi gọi món không làm đổi tiền của đơn đang mở", async () => {
    const o = await newOrder(4);
    await addItems(actor, o.id, null, [{ productId: ids.roll, quantity: 2 }]);
    await prisma.product.update({ where: { id: ids.roll }, data: { price: 99000 } });
    await addItems(actor, o.id, null, [{ productId: ids.beer }]);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items[0].unitPrice).toBe(65000);
    expect(view.totals.itemsTotal).toBe(65000 * 2 + 25000);
    await prisma.product.update({ where: { id: ids.roll }, data: { price: 65000 } });
    // Bia rượu luôn chụp thuế suất 10%
    expect(view.items[1].taxRateBp).toBe(1000);
  });

  it("T1A.5 món chờ cân chưa nhập cân thì chưa thanh toán được; nhập cân thì tính lại tiền", async () => {
    const o = await newOrder(5);
    const r = await addItems(actor, o.id, null, [{ productId: ids.fish, quantity: 1 }]);
    expect(await paymentBlockers(o.id)).toEqual(["ĐH cá hấp chưa nhập cân"]);
    await setWeight(actor, o.id, null, r.itemIds[0], "1.35");
    expect(await paymentBlockers(o.id)).toEqual([]);
    expect((await getOrder(actor.branchId, o.id)).totals.itemsTotal).toBe(607500);
  });

  it("T1A.6 mỗi lần gửi một phiếu cho mỗi khu có món; món đã gửi không gửi lại; T1A.15 luồng gọi thêm", async () => {
    const o = await newOrder(6);
    await addItems(actor, o.id, null, [
      { productId: ids.beef },
      { productId: ids.roll },
      { productId: ids.beer },
    ]);
    const first = await sendToKitchen(actor, o.id, null);
    expect(first.sent).toBe(3);
    let tickets = await prisma.kitchenTicket.findMany({ where: { orderId: o.id } });
    expect(tickets.map((t) => t.stationId).sort()).toEqual([ids.hot, ids.cold, ids.bar].sort());
    expect(new Set(tickets.map((t) => t.batch))).toEqual(new Set([1]));
    // Gửi lại khi không còn món nháp: không có phiếu mới
    expect((await sendToKitchen(actor, o.id, null)).sent).toBe(0);
    await addItems(actor, o.id, null, [
      { productId: ids.rice },
      { productId: ids.beef, quantity: 2 },
    ]);
    const second = await sendToKitchen(actor, o.id, null);
    expect(second.sent).toBe(2);
    tickets = await prisma.kitchenTicket.findMany({ where: { orderId: o.id, batch: 2 } });
    expect(tickets).toHaveLength(1);
    expect(tickets[0].stationId).toBe(ids.hot);
    const lines = (tickets[0].lines as { items: { name: string; quantity: number }[] }).items;
    expect(lines.map((l) => `${l.quantity} ${l.name}`).sort()).toEqual([
      "1 ĐH cơm chiên",
      "2 ĐH bò lúc lắc",
    ]);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items.every((i) => i.status === "SENT")).toBe(true);
    expect(view.totals.itemsTotal).toBe(165000 * 3 + 65000 + 25000 + 95000);
  });

  it("món đã gửi bếp không sửa số lượng hay xóa được, chỉ hủy", async () => {
    const o = await newOrder(7);
    const r = await addItems(actor, o.id, null, [{ productId: ids.beef }]);
    await updateItem(actor, o.id, null, r.itemIds[0], { quantity: 2 });
    await sendToKitchen(actor, o.id, null);
    await expect(
      updateItem(actor, o.id, null, r.itemIds[0], { quantity: 1 }),
    ).rejects.toMatchObject({ code: "RULE_VIOLATION" });
    await expect(removeDraftItem(actor, o.id, null, r.itemIds[0])).rejects.toMatchObject({
      code: "RULE_VIOLATION",
    });
  });

  it("T1A.8 hủy món đã gửi: thiếu lý do bị từ chối; hủy một phần tách dòng, có phiếu hủy và nhật ký", async () => {
    const o = await newOrder(8);
    const r = await addItems(actor, o.id, null, [{ productId: ids.beef, quantity: 3 }]);
    await sendToKitchen(actor, o.id, null);
    await expect(
      cancelItem(actor, o.id, null, r.itemIds[0], { reason: " " }, null),
    ).rejects.toThrow();
    await cancelItem(
      actor,
      o.id,
      null,
      r.itemIds[0],
      { quantity: 1, reason: "Khách đổi món" },
      { id: actor.userId!, name: "Minh" },
    );
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items.map((i) => [i.quantity, i.status])).toEqual([
      [2, "SENT"],
      [1, "CANCELLED"],
    ]);
    expect(view.totals.itemsTotal).toBe(330000);
    const cancelTicket = await prisma.kitchenTicket.findFirstOrThrow({
      where: { orderId: o.id, kind: "CANCEL" },
    });
    expect(cancelTicket.stationId).toBe(ids.hot);
    expect((cancelTicket.lines as { reason: string }).reason).toBe("Khách đổi món");
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "order.item_void", entityId: o.id },
    });
    expect(log.reason).toBe("Khách đổi món");
    expect(log.sensitive).toBe(true);
  });

  it("T1A.9 kiểm đồ: trả lại 2 trong 5 thì tiền tính trên 3, nhật ký ghi 2", async () => {
    const o = await newOrder(9);
    const r = await addItems(actor, o.id, null, [{ productId: ids.beer, quantity: 5 }]);
    await sendToKitchen(actor, o.id, null);
    await returnItem(actor, o.id, null, r.itemIds[0], 2, "Khách không mở");
    expect((await getOrder(actor.branchId, o.id)).totals.itemsTotal).toBe(75000);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "order.item_return", entityId: o.id },
    });
    expect(log.after).toMatchObject({ tra_lai: 2, con_tinh_tien: 3 });
    await expect(returnItem(actor, o.id, null, r.itemIds[0], 4)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("T1A.10 hai lệnh sửa cùng phiên bản thì lệnh sau bị từ chối", async () => {
    const o = await newOrder(10);
    const r = await addItems(actor, o.id, o.version, [{ productId: ids.beef }]);
    const v = r.version;
    await updateItem(actor, o.id, v, r.itemIds[0], { quantity: 2 });
    await expect(updateItem(actor, o.id, v, r.itemIds[0], { quantity: 3 })).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect((await getOrder(actor.branchId, o.id)).items[0].quantity).toBe(2);
  });

  it("T1A.11 gửi lại cùng lệnh thêm món (cùng mã chống trùng) không tạo dòng thứ hai", async () => {
    const o = await newOrder(11);
    const k = key();
    const a = await addItems(actor, o.id, null, [{ productId: ids.roll }], k);
    const b = await addItems(actor, o.id, null, [{ productId: ids.roll }], k);
    expect(b).toEqual(a);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items.map((i) => i.quantity)).toEqual([1]);
    // Mở đơn: gửi lại cùng mã trả lại đúng đơn cũ
    await cancelOrder(actor, o.id, null, "Mở nhầm bàn", null);
    const k2 = key();
    const o1 = await openOrder(actor, { tableIds: [tables[11]], guestCount: 2 }, k2);
    const o2 = await openOrder(actor, { tableIds: [tables[11]], guestCount: 2 }, k2);
    expect(o2.id).toBe(o1.id);
  });

  it("nhiều máy gọi món cùng lúc vào một đơn: không mất món, tổng tiền đủ mọi món", async () => {
    for (let i = 0; i < 5; i++) {
      const o = await openOrder(actor, { type: "TAKEAWAY" });
      await Promise.all(
        [ids.beef, ids.rice, ids.roll, ids.beer].map((productId) =>
          addItems(actor, o.id, null, [{ productId }], key()),
        ),
      );
      const row = await prisma.order.findUniqueOrThrow({
        where: { id: o.id },
        include: { items: true },
      });
      expect(row.items).toHaveLength(4);
      expect(row.itemsTotal).toBe(165000 + 95000 + 65000 + 25000);
      expect(row.version).toBe(o.version + 4);
    }
  });

  it("hai máy mở cùng một bàn trống cùng lúc: chỉ một máy mở được", async () => {
    const r = await Promise.allSettled(
      [1, 2, 3].map(() =>
        openOrder(actor, { type: "DINE_IN", tableIds: [tables[12]], guestCount: 2 }, key()),
      ),
    );
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("hủy đơn: bàn trở về trống, món đã gửi có phiếu hủy", async () => {
    const view = (await getFloor(actor.branchId)).tables.find((t) => t.id === tables[11])!;
    const orderId = view.orderIds[0];
    await addItems(actor, orderId, null, [{ productId: ids.beef }]);
    await sendToKitchen(actor, orderId, null);
    await cancelOrder(actor, orderId, null, "Khách bỏ về", null);
    const after = (await getFloor(actor.branchId)).tables.find((t) => t.id === tables[11])!;
    expect(after.orderIds).toEqual([]);
    expect(await prisma.kitchenTicket.count({ where: { orderId, kind: "CANCEL" } })).toBe(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe(
      "CANCELLED",
    );
  });

  it("món tự thêm khi mở đơn theo số khách; thứ tự món mới lên đầu theo cài đặt", async () => {
    await saveDefaultItems(actor, [
      { productId: ids.towel, quantity: 1, perGuest: true, orderTypes: ["DINE_IN"] },
    ]);
    await updateSettings(actor, { "order.newItemsFirst": true });
    try {
      const area = await prisma.diningTable.findUniqueOrThrow({ where: { id: tables[0] } });
      const extra = await prisma.diningTable.create({
        data: { branchId: actor.branchId, areaId: area.areaId, name: "ĐH thêm", seats: 4 },
      });
      const second = await prisma.diningTable.create({
        data: { branchId: actor.branchId, areaId: area.areaId, name: "ĐH ngồi chung", seats: 4 },
      });
      // Cả nhóm ngồi hai bàn vẫn chỉ tính một khăn mỗi khách.
      const o = await openOrder(actor, { tableIds: [extra.id, second.id], guestCount: 6 });
      await addItems(actor, o.id, null, [{ productId: ids.beef }]);
      const view = await getOrder(actor.branchId, o.id);
      expect(view.items.map((i) => [i.name, i.quantity])).toEqual([
        ["ĐH bò lúc lắc", 1],
        ["ĐH khăn lạnh", 6],
      ]);
    } finally {
      await saveDefaultItems(actor, []);
      await updateSettings(actor, { "order.newItemsFirst": false });
    }
  });
});
