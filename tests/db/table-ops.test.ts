import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { addItems, openOrder, sendToKitchen, setWeight } from "@/modules/orders/orders";
import {
  changeOrderType,
  detachTable,
  mergeOrders,
  moveTable,
  splitOrder,
} from "@/modules/orders/table-ops";
import { getFloor, getOrder } from "@/modules/orders/queries";
import { MAX_ORDER_TABLES } from "@/modules/orders/seating";
import { listKitchenTickets } from "@/modules/orders/kitchen";
import * as splitRoute from "@/app/api/orders/[id]/split/route";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { collectPayment } from "@/modules/payments/payments";
import { ensureOpenShift, ensureSeed, loginAs, params, request, resetUser } from "./helpers";

// 1B.1 chuyển, ghép, tách bàn (KE-HOACH 5.7): T1B.1 đến T1B.5 và các quy tắc đi kèm.

let actor: ReturnType<typeof actorOf>;
const ids: Record<string, string> = {};
let tables: string[] = [];
let tableName: Record<string, string> = {};
let used = 0;

/** Mỗi bài dùng bàn riêng để không giẫm lên nhau. */
const freeTable = () => tables[used++];

async function newOrder(guestCount = 2, tableId = freeTable()) {
  const o = await openOrder(actor, { type: "DINE_IN", tableIds: [tableId], guestCount });
  return { ...o, tableId };
}

async function itemsTotal(orderId: string) {
  return (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).itemsTotal;
}

async function tablesOf(orderId: string) {
  const floor = await getFloor(actor.branchId);
  return floor.orders.find((o) => o.id === orderId)?.tableIds ?? [];
}

beforeAll(async () => {
  await ensureSeed();
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  const stations = await prisma.station.findMany({ where: { branchId: actor.branchId } });
  ids.hot = stations.find((x) => x.name === "Bếp nóng")!.id;
  ids.bar = stations.find((x) => x.name === "Quầy bar")!.id;
  const food = await createCategory(actor, { name: "TB món ăn", stationId: ids.hot, active: true });
  const drink = await createCategory(actor, { name: "TB bia", stationId: ids.bar, active: true });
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
  ids.beef = await mk("TB bò lúc lắc", food.id, 165000);
  ids.rice = await mk("TB cơm chiên", food.id, 95000);
  ids.beer = await mk("TB bia", drink.id, 25000, { alcoholTobacco: true });
  ids.fish = await mk("TB cá hấp", food.id, 450000, { byWeight: true, unit: "kg" });
  ids.combo = (
    await saveProduct(actor, null, {
      name: "TB combo",
      categoryId: food.id,
      price: 199000,
      unit: "set",
      kind: "COMBO",
      taxRate: "DEFAULT",
      active: true,
      combo: {
        items: [
          { productId: ids.rice, quantity: 1 },
          { productId: ids.beer, quantity: 2 },
        ],
        groups: [],
      },
    } as never)
  ).id;
  const area = await saveArea(actor, null, { name: "TB khu thử", active: true });
  await bulkCreateTables(actor, {
    areaId: area.id,
    prefix: "TB",
    start: 1,
    count: 90 + MAX_ORDER_TABLES + 2,
    seats: 4,
  });
  const rows = await prisma.diningTable.findMany({
    where: { areaId: area.id },
    orderBy: { sortOrder: "asc" },
  });
  tables = rows.map((t) => t.id);
  tableName = Object.fromEntries(rows.map((t) => [t.id, t.name]));
});

afterAll(async () => {
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "kt:" } },
  });
});

describe("1B.1 chuyển, ghép, tách bàn", () => {
  it("1B.1.1 chuyển sang bàn trống, món giữ trạng thái, bếp nhận phiếu báo; bàn có khách thì hỏi ghép", async () => {
    const o = await newOrder();
    await addItems(actor, o.id, null, [{ productId: ids.beef }, { productId: ids.beer }]);
    await sendToKitchen(actor, o.id, null);
    const to = freeTable();
    await moveTable(actor, o.id, null, { toTableId: to });

    const floor = await getFloor(actor.branchId);
    expect(floor.tables.find((t) => t.id === o.tableId)!.orderIds).toEqual([]);
    expect(floor.tables.find((t) => t.id === to)!.orderIds).toEqual([o.id]);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items.every((i) => i.status === "SENT")).toBe(true);
    const notices = await prisma.kitchenTicket.findMany({
      where: { orderId: o.id, kind: "NOTICE" },
    });
    expect(notices.map((n) => n.stationId).sort()).toEqual([ids.hot, ids.bar].sort());
    const content = notices[0].lines as { reason: string; tables: string };
    expect(content.reason).toBe(`${tableName[o.tableId]} chuyển sang ${tableName[to]}`);
    expect(content.tables).toBe(tableName[to]);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "order.move_table", entityId: o.id },
    });
    expect(log.before).toEqual({ ban: tableName[o.tableId] });
    expect(log.after).toEqual({ ban: tableName[to] });

    // Bàn đích có khách: không chuyển chồng lên, trả về đơn của bàn đó để hỏi ghép
    const other = await newOrder();
    await expect(moveTable(actor, o.id, null, { toTableId: other.tableId })).rejects.toMatchObject({
      code: "CONFLICT",
      details: { orderIds: [other.id] },
    });
    // Bỏ chọn in phiếu báo thì bếp không nhận phiếu
    await moveTable(actor, o.id, null, { toTableId: freeTable(), notifyKitchen: false });
    expect(await prisma.kitchenTicket.count({ where: { orderId: o.id, kind: "NOTICE" } })).toBe(2);
  });

  it("1B.1.2 đổi tại bàn sang mang về (bàn trống, có số thứ tự) và ngược lại", async () => {
    const o = await newOrder();
    await addItems(actor, o.id, null, [{ productId: ids.beef }]);
    await sendToKitchen(actor, o.id, null);
    await changeOrderType(actor, o.id, null, { type: "TAKEAWAY" });
    let view = await getOrder(actor.branchId, o.id);
    expect(view.type).toBe("TAKEAWAY");
    expect(view.tables).toEqual([]);
    expect(view.queueNumber).toBeGreaterThan(0);
    const notice = await prisma.kitchenTicket.findFirstOrThrow({
      where: { orderId: o.id, kind: "NOTICE" },
    });
    expect((notice.lines as { reason: string }).reason).toBe(
      `${tableName[o.tableId]} chuyển sang Mang về #${view.queueNumber}`,
    );
    await expect(changeOrderType(actor, o.id, null, { type: "DINE_IN" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const to = freeTable();
    await changeOrderType(actor, o.id, null, { type: "DINE_IN", tableId: to });
    view = await getOrder(actor.branchId, o.id);
    expect(view.type).toBe("DINE_IN");
    expect(view.tables.map((t) => t.id)).toEqual([to]);
  });

  it("mở hai bàn chung một đơn, giữ đúng bàn chính và số khách, thanh toán giải phóng cả nhóm", async () => {
    const [second, first] = [freeTable(), freeTable()];
    const o = await openOrder(actor, { tableIds: [first, second], guestCount: 7 });
    expect(await tablesOf(o.id)).toEqual([first, second]);
    const floor = await getFloor(actor.branchId);
    for (const id of [first, second])
      expect(floor.tables.find((t) => t.id === id)?.orderIds).toEqual([o.id]);
    await addItems(actor, o.id, null, [{ productId: ids.beef }]);
    await sendToKitchen(actor, o.id, null);
    const sent = await listKitchenTickets(actor.branchId, o.id);
    expect(sent[0].tables).toBe(`${tableName[first]}, ${tableName[second]}`);
    const before = await getOrder(actor.branchId, o.id);
    const extra = [freeTable(), freeTable()];
    await moveTable(actor, o.id, before.version, { mode: "attach", toTableIds: extra });
    const view = await getOrder(actor.branchId, o.id);
    expect(view.tables.map((t) => t.id)).toEqual([first, second, ...extra]);
    expect(view.guestCount).toBe(7);
    expect(view.version).toBe(before.version + 1);
    expect(view.totals).toEqual(before.totals);
    expect(view.items.map((i) => [i.id, i.status])).toEqual(
      before.items.map((i) => [i.id, i.status]),
    );
    expect(await listKitchenTickets(actor.branchId, o.id)).toEqual(sent);
    await ensureOpenShift(actor);
    const method = (await ensurePaymentMethods(actor.branchId)).find((m) => m.kind === "CASH")!;
    await collectPayment(actor, o.id, null, {
      methodId: method.id,
      amount: view.totals.total,
      print: false,
      openDrawer: false,
      buyer: null,
    });
    const closed = await getOrder(actor.branchId, o.id);
    expect(closed.paymentStatus).toBe("PAID");
    expect(closed.tables.map((t) => t.id)).toEqual([first, second, ...extra]);
    const after = await getFloor(actor.branchId);
    for (const id of [first, second, ...extra])
      expect(after.tables.find((t) => t.id === id)?.orderIds).toEqual([]);
  });

  it("ghép bàn trống ngay khi chưa gọi món, phát hiện bàn bận thì không ghép dở", async () => {
    const o = await newOrder(6);
    const other = await newOrder();
    const empty = freeTable();
    const join = (toTableIds: string[]) =>
      moveTable(actor, o.id, o.version, { mode: "attach", toTableIds });
    await expect(join([empty, other.tableId])).rejects.toMatchObject({
      code: "CONFLICT",
      details: { orderIds: [other.id] },
    });
    await expect(join([empty, empty])).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(join([o.tableId, empty])).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await tablesOf(o.id)).toEqual([o.tableId]);
    expect(await tablesOf(other.id)).toEqual([other.tableId]);
    expect((await getOrder(actor.branchId, o.id)).version).toBe(o.version);
    await join([empty]);
    expect(await tablesOf(o.id)).toEqual([o.tableId, empty]);
    expect((await getOrder(actor.branchId, o.id)).items).toHaveLength(0);
  });

  it("hai máy cùng chọn một bàn trống thì chỉ một nhóm nhận được bàn", async () => {
    const a = await newOrder();
    const b = await newOrder();
    const shared = freeTable();
    const extraA = freeTable(),
      extraB = freeTable();
    const attempts = await Promise.allSettled([
      moveTable(actor, a.id, a.version, { mode: "attach", toTableIds: [extraA, shared] }),
      moveTable(actor, b.id, b.version, { mode: "attach", toTableIds: [extraB, shared] }),
    ]);
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "CONFLICT" },
    });
    const firstWon = attempts[0].status === "fulfilled";
    expect(await tablesOf(a.id)).toEqual(firstWon ? [a.tableId, extraA, shared] : [a.tableId]);
    expect(await tablesOf(b.id)).toEqual(firstWon ? [b.tableId] : [b.tableId, extraB, shared]);
  });

  it("ghép 1 thành 3 bàn, chuyển cả nhóm sang 2 rồi 1 bàn, giữ một đơn và không làm lại món", async () => {
    const o = await newOrder(7);
    const from = [o.tableId, freeTable(), freeTable()];
    const to = [freeTable(), freeTable()].reverse();
    const place = (ids: string[]) => ids.map((id) => tableName[id]).join(" + ");
    await moveTable(actor, o.id, o.version, { mode: "attach", toTableIds: from.slice(1) });
    expect(await tablesOf(o.id)).toEqual(from);
    await addItems(actor, o.id, null, [{ productId: ids.beef }, { productId: ids.beer }]);
    await sendToKitchen(actor, o.id, null);
    const before = await getOrder(actor.branchId, o.id);
    await moveTable(actor, o.id, before.version, {
      mode: "moveAll",
      toTableIds: to,
      notifyKitchen: true,
    });
    const after = await getOrder(actor.branchId, o.id);
    expect(after.tables.map((t) => t.id)).toEqual(to);
    expect(after).toMatchObject({
      id: o.id,
      code: o.code,
      guestCount: 7,
      version: before.version + 1,
      totals: before.totals,
    });
    expect(after.items.map((i) => [i.id, i.status])).toEqual(
      before.items.map((i) => [i.id, i.status]),
    );
    const floor = await getFloor(actor.branchId);
    for (const id of from) expect(floor.tables.find((t) => t.id === id)?.orderIds).toEqual([]);
    for (const id of to) expect(floor.tables.find((t) => t.id === id)?.orderIds).toEqual([o.id]);
    const tickets = await listKitchenTickets(actor.branchId, o.id);
    expect(tickets.filter((t) => t.kind === "ORDER")).toHaveLength(2);
    const notices = tickets.filter((t) => t.kind === "NOTICE");
    expect(notices).toHaveLength(2);
    for (const n of notices) expect(n.reason).toBe(`${place(from)} chuyển sang ${place(to)}`);
    const logs = await prisma.auditLog.findMany({
      where: { entityId: o.id, action: "order.move_table" },
    });
    expect(logs).toMatchObject([{ before: { ban: place(from) }, after: { ban: place(to) } }]);

    // Trở lại một bàn cũ vừa trống, không gửi thêm thông báo khi đã bỏ chọn.
    await moveTable(actor, o.id, after.version, {
      mode: "moveAll",
      toTableIds: [from[2]],
      notifyKitchen: false,
    });
    expect(await tablesOf(o.id)).toEqual([from[2]]);
    expect(await listKitchenTickets(actor.branchId, o.id)).toEqual(tickets);
    const finalFloor = await getFloor(actor.branchId);
    for (const id of to) expect(finalFloor.tables.find((t) => t.id === id)?.orderIds).toEqual([]);
  });

  it("chuyển một bàn sang đủ 20 bàn, chặn bàn thứ 21 và chỉ lưu nhóm cuối trên đơn đã thu", async () => {
    const o = await newOrder(40);
    await addItems(actor, o.id, null, [{ productId: ids.rice }]);
    await sendToKitchen(actor, o.id, null);
    const before = await getOrder(actor.branchId, o.id);
    const group = Array.from({ length: MAX_ORDER_TABLES }, freeTable).reverse();
    const extra = freeTable();
    await expect(
      moveTable(actor, o.id, before.version, { mode: "moveAll", toTableIds: [...group, extra] }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(await tablesOf(o.id)).toEqual([o.tableId]);
    await moveTable(actor, o.id, before.version, { mode: "moveAll", toTableIds: group });
    await expect(
      moveTable(actor, o.id, null, { mode: "attach", toTableIds: [extra] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await tablesOf(o.id)).toEqual(group);
    await ensureOpenShift(actor);
    const method = (await ensurePaymentMethods(actor.branchId)).find((m) => m.kind === "CASH")!;
    await collectPayment(actor, o.id, null, {
      methodId: method.id,
      amount: before.totals.total,
      print: false,
      openDrawer: false,
      buyer: null,
    });
    const closed = await getOrder(actor.branchId, o.id);
    expect(closed.paymentStatus).toBe("PAID");
    expect(closed.tables.map((t) => t.id)).toEqual(group);
    expect(closed.guestCount).toBe(40);
    const floor = await getFloor(actor.branchId);
    for (const id of [o.tableId, ...group, extra])
      expect(floor.tables.find((t) => t.id === id)?.orderIds).toEqual([]);
  });

  it("không trả bàn cũ khi đích bận, trùng, thuộc nhóm hiện tại hoặc đơn đã thay đổi", async () => {
    const from = [freeTable(), freeTable(), freeTable()];
    const o = await openOrder(actor, { tableIds: from, guestCount: 7 });
    const occupied = await newOrder();
    const free = freeTable();
    const move = (toTableIds: string[]) =>
      moveTable(actor, o.id, o.version, { mode: "moveAll", toTableIds });
    await expect(move([free, occupied.tableId])).rejects.toMatchObject({
      code: "CONFLICT",
      details: { orderIds: [occupied.id] },
    });
    await expect(move([free, free])).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(move([from[1], free])).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(move([])).rejects.toThrow();
    await addItems(actor, o.id, o.version, [{ productId: ids.rice }]);
    await expect(move([free])).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await tablesOf(o.id)).toEqual(from);
    expect(await tablesOf(occupied.id)).toEqual([occupied.tableId]);
    expect((await getFloor(actor.branchId)).tables.find((t) => t.id === free)?.orderIds).toEqual(
      [],
    );
    expect(
      await prisma.auditLog.count({ where: { entityId: o.id, action: "order.move_table" } }),
    ).toBe(0);
  });

  it("hai nhóm cùng chuyển tới một bàn, nhóm chậm giữ nguyên chỗ và đơn khác ở bàn cũ vẫn còn", async () => {
    const a = [freeTable(), freeTable()],
      b = [freeTable(), freeTable()];
    const first = await openOrder(actor, { tableIds: a });
    const second = await openOrder(actor, { tableIds: b });
    const other = await openOrder(actor, { tableIds: [a[0]], allowShared: true });
    const common = freeTable(),
      x = freeTable(),
      y = freeTable();
    const attempts = await Promise.allSettled([
      moveTable(actor, first.id, first.version, { mode: "moveAll", toTableIds: [x, common] }),
      moveTable(actor, second.id, second.version, { mode: "moveAll", toTableIds: [common, y] }),
    ]);
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "CONFLICT" },
    });
    const firstWon = attempts[0].status === "fulfilled";
    expect(await tablesOf(first.id)).toEqual(firstWon ? [x, common] : a);
    expect(await tablesOf(second.id)).toEqual(firstWon ? b : [common, y]);
    expect(await tablesOf(other.id)).toEqual([a[0]]);
  });

  it("1B.1.4 một đơn nhiều bàn: gắn thêm bàn, bỏ bàn; đơn chỉ còn một bàn thì không bỏ được", async () => {
    const o = await newOrder(8);
    const extra = freeTable();
    await moveTable(actor, o.id, null, { toTableId: extra, mode: "attach" });
    expect(await tablesOf(o.id)).toEqual([o.tableId, extra]);
    // Đơn nhiều bàn: chuyển bàn phải chỉ rõ bàn nào
    await expect(moveTable(actor, o.id, null, { toTableId: freeTable() })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    // Chuyển bàn chính: bàn mới giữ vị trí bàn chính
    const to = freeTable();
    await moveTable(actor, o.id, null, { toTableId: to, fromTableId: o.tableId });
    expect(await tablesOf(o.id)).toEqual([to, extra]);
    await detachTable(actor, o.id, null, extra);
    expect(await tablesOf(o.id)).toEqual([to]);
    await expect(detachTable(actor, o.id, null, to)).rejects.toMatchObject({
      code: "RULE_VIOLATION",
    });
    expect(
      await prisma.auditLog.count({
        where: { entityId: o.id, action: { in: ["order.attach_table", "order.detach_table"] } },
      }),
    ).toBe(2);
  });

  it("T1B.5 ghép: đơn nguồn đóng 'đã ghép', bàn nguồn trống hoặc gắn vào đơn đích theo lựa chọn", async () => {
    const a = await newOrder(4);
    await addItems(actor, a.id, null, [{ productId: ids.beef, quantity: 2 }]);
    await sendToKitchen(actor, a.id, null);
    const b = await newOrder(2);
    await addItems(actor, b.id, null, [{ productId: ids.beer, quantity: 3 }]);
    await sendToKitchen(actor, b.id, null);
    await addItems(actor, b.id, null, [{ productId: ids.rice }]); // món chưa gửi vẫn chưa gửi
    const before = (await itemsTotal(a.id)) + (await itemsTotal(b.id));

    await mergeOrders(actor, a.id, null, { sourceOrderIds: [b.id], keepTables: false });
    const src = await prisma.order.findUniqueOrThrow({ where: { id: b.id } });
    expect(src.status).toBe("MERGED");
    expect(src.mergedIntoId).toBe(a.id);
    expect(src.itemsTotal).toBe(0);
    expect(await itemsTotal(a.id)).toBe(before);
    let view = await getOrder(actor.branchId, a.id);
    expect(view.guestCount).toBe(6);
    expect(view.items.map((i) => [i.name, i.quantity, i.status])).toEqual([
      ["TB bò lúc lắc", 2, "SENT"],
      ["TB bia", 3, "SENT"],
      ["TB cơm chiên", 1, "DRAFT"],
    ]);
    expect((await getOrder(actor.branchId, b.id)).mergedInto).toMatchObject({ id: a.id });
    let floor = await getFloor(actor.branchId);
    expect(floor.tables.find((t) => t.id === b.tableId)!.orderIds).toEqual([]);
    // Bếp chỉ nhận phiếu báo cho món đã gửi của đơn nguồn
    const notice = await prisma.kitchenTicket.findFirstOrThrow({
      where: { orderId: a.id, kind: "NOTICE" },
    });
    expect(notice.stationId).toBe(ids.bar);
    expect((notice.lines as { reason: string }).reason).toBe(
      `${tableName[b.tableId]} ghép vào ${tableName[a.tableId]}`,
    );
    // Lịch sử gửi bếp của đơn đích có cả phiếu của đơn đã ghép vào
    const history = await listKitchenTickets(actor.branchId, a.id);
    expect(history.some((t) => t.fromOrder === b.code)).toBe(true);

    // Giữ bàn nguồn: bàn của đơn nguồn gắn vào đơn đích
    const c = await newOrder(3);
    await addItems(actor, c.id, null, [{ productId: ids.beef }]);
    await mergeOrders(actor, a.id, null, { sourceOrderIds: [c.id], keepTables: true });
    floor = await getFloor(actor.branchId);
    expect(floor.tables.find((t) => t.id === c.tableId)!.orderIds).toEqual([a.id]);
    expect(await tablesOf(a.id)).toEqual([a.tableId, c.tableId]);
    view = await getOrder(actor.branchId, a.id);
    expect(view.guestCount).toBe(9);
    await expect(mergeOrders(actor, a.id, null, { sourceOrderIds: [a.id] })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(
      await prisma.auditLog.count({
        where: { action: "order.merge", entityId: { in: [a.id, c.id] } },
      }),
    ).toBe(3);
  });

  it("T1B.2 tách 2 trong 5: dòng gốc còn 3, dòng mới 2, trạng thái bếp giữ nguyên; khách hàng sao sang đơn mới", async () => {
    const o = await newOrder(4);
    const customer = await prisma.customer.upsert({
      where: { branchId_phone: { branchId: actor.branchId, phone: "0900000002" } },
      create: { branchId: actor.branchId, name: "Khách tách bàn", phone: "0900000002" },
      update: {},
    });
    await prisma.order.update({ where: { id: o.id }, data: { customerId: customer.id } });
    const r = await addItems(actor, o.id, null, [
      { productId: ids.beer, quantity: 5 },
      { productId: ids.beef },
    ]);
    await sendToKitchen(actor, o.id, null);
    const beerId = r.itemIds[0];
    const to = freeTable();
    const res = await splitOrder(actor, o.id, null, {
      lines: [{ itemId: beerId, quantity: 2 }],
      target: { kind: "table", tableId: to },
      guests: 1,
    });
    expect(res.created).toBe(true);
    const src = await getOrder(actor.branchId, o.id);
    const dst = await getOrder(actor.branchId, res.targetOrderId);
    expect(src.items.find((i) => i.id === beerId)).toMatchObject({ quantity: 3, status: "SENT" });
    expect(dst.items).toHaveLength(1);
    expect(dst.items[0]).toMatchObject({ name: "TB bia", quantity: 2, status: "SENT" });
    const copy = await prisma.orderItem.findUniqueOrThrow({ where: { id: dst.items[0].id } });
    expect(copy.splitFromId).toBe(beerId);
    expect(copy.taxRateBp).toBe(1000);
    expect(dst.tables.map((t) => t.id)).toEqual([to]);
    expect([src.guestCount, dst.guestCount]).toEqual([3, 1]);
    expect(src.totals.itemsTotal + dst.totals.itemsTotal).toBe(25000 * 5 + 165000);
    const newOrderRow = await prisma.order.findUniqueOrThrow({ where: { id: res.targetOrderId } });
    expect(newOrderRow.customerId).toBe(customer.id);
    // Bếp không nhận lại phiếu làm món, chỉ nhận phiếu báo
    expect(
      await prisma.kitchenTicket.count({ where: { orderId: res.targetOrderId, kind: "ORDER" } }),
    ).toBe(0);
    const notice = await prisma.kitchenTicket.findFirstOrThrow({
      where: { orderId: res.targetOrderId, kind: "NOTICE" },
    });
    expect((notice.lines as { items: { quantity: number }[] }).items[0].quantity).toBe(2);

    // Tách sang bàn đang có khách: món nhập vào đơn của bàn đó
    const busy = await newOrder(2);
    const res2 = await splitOrder(actor, o.id, null, {
      lines: [{ itemId: beerId, quantity: 1 }],
      target: { kind: "table", tableId: busy.tableId },
    });
    expect(res2).toMatchObject({ created: false, targetOrderId: busy.id });
    expect((await getOrder(actor.branchId, busy.id)).totals.itemsTotal).toBe(25000);
  });

  it("T1B.3 combo và món theo cân không tách lẻ được; tách nguyên dòng thì được; đơn gốc phải còn món", async () => {
    const o = await newOrder();
    const r = await addItems(actor, o.id, null, [
      { productId: ids.combo, quantity: 2 },
      { productId: ids.fish, quantity: 1 },
      { productId: ids.beef },
    ]);
    const [comboId, fishId, beefId] = r.itemIds;
    await setWeight(actor, o.id, null, fishId, "1.35");
    await sendToKitchen(actor, o.id, null);
    await expect(
      splitOrder(actor, o.id, null, {
        lines: [{ itemId: comboId, quantity: 1 }],
        target: { kind: "bill" },
      }),
    ).rejects.toMatchObject({ code: "RULE_VIOLATION" });
    await expect(
      splitOrder(actor, o.id, null, {
        lines: [{ itemId: fishId, quantity: "0.5" }],
        target: { kind: "bill" },
      }),
    ).rejects.toMatchObject({ code: "RULE_VIOLATION" });
    await expect(
      splitOrder(actor, o.id, null, {
        lines: [
          { itemId: comboId, quantity: 2 },
          { itemId: fishId, quantity: "1.35" },
          { itemId: beefId, quantity: 1 },
        ],
        target: { kind: "bill" },
      }),
    ).rejects.toMatchObject({ code: "RULE_VIOLATION" });

    const res = await splitOrder(actor, o.id, null, {
      lines: [
        { itemId: comboId, quantity: 2 },
        { itemId: fishId, quantity: "1.35" },
      ],
      target: { kind: "bill" },
    });
    const dst = await getOrder(actor.branchId, res.targetOrderId);
    expect(dst.items.map((i) => [i.name, i.quantity, i.children.length])).toEqual([
      ["TB combo", 2, 2],
      ["TB cá hấp", 1.35, 0],
    ]);
    expect(dst.totals.itemsTotal).toBe(199000 * 2 + 607500);
    expect((await getOrder(actor.branchId, o.id)).items.map((i) => i.name)).toEqual([
      "TB bò lúc lắc",
    ]);
  });

  it("T1B.4 đơn đã thu một phần không chuyển, tách, ghép nguồn được; vẫn làm đơn đích khi ghép được", async () => {
    const p = await newOrder();
    const r = await addItems(actor, p.id, null, [{ productId: ids.beer, quantity: 4 }]);
    await prisma.order.update({
      where: { id: p.id },
      data: { paidTotal: 50000, paymentStatus: "PARTIAL" },
    });
    const other = await newOrder();
    await addItems(actor, other.id, null, [{ productId: ids.beef }]);
    const blocked = { code: "RULE_VIOLATION" };
    await expect(moveTable(actor, p.id, null, { toTableId: freeTable() })).rejects.toMatchObject(
      blocked,
    );
    await expect(
      moveTable(actor, p.id, null, { mode: "moveAll", toTableIds: [freeTable(), freeTable()] }),
    ).rejects.toMatchObject(blocked);
    await expect(changeOrderType(actor, p.id, null, { type: "TAKEAWAY" })).rejects.toMatchObject(
      blocked,
    );
    await expect(
      splitOrder(actor, p.id, null, {
        lines: [{ itemId: r.itemIds[0], quantity: 1 }],
        target: { kind: "bill" },
      }),
    ).rejects.toMatchObject(blocked);
    await expect(
      mergeOrders(actor, other.id, null, { sourceOrderIds: [p.id] }),
    ).rejects.toMatchObject(blocked);
    // Tách từ đơn khác sang bàn của đơn đã thu một phần cũng không được
    const extra = await addItems(actor, other.id, null, [{ productId: ids.beer, quantity: 2 }]);
    await expect(
      splitOrder(actor, other.id, null, {
        lines: [{ itemId: extra.itemIds[0], quantity: 1 }],
        target: { kind: "table", tableId: p.tableId },
      }),
    ).rejects.toMatchObject(blocked);
    // Làm đơn đích thì được
    await mergeOrders(actor, p.id, null, { sourceOrderIds: [other.id] });
    expect(await itemsTotal(p.id)).toBe(25000 * 4 + 165000 + 25000 * 2);
  });

  it("1B.1.6 tách hóa đơn cùng bàn: một bàn hai hóa đơn; chuyển món giữa hai hóa đơn của cùng bàn", async () => {
    const o = await newOrder(4);
    const r = await addItems(actor, o.id, null, [
      { productId: ids.beef, quantity: 2 },
      { productId: ids.rice, quantity: 2 },
    ]);
    const res = await splitOrder(actor, o.id, null, {
      lines: [{ itemId: r.itemIds[1], quantity: 2 }],
      target: { kind: "bill" },
      guests: 2,
    });
    const floor = await getFloor(actor.branchId);
    expect(floor.tables.find((t) => t.id === o.tableId)!.orderIds.sort()).toEqual(
      [o.id, res.targetOrderId].sort(),
    );
    const bill2 = await getOrder(actor.branchId, res.targetOrderId);
    expect(bill2.items[0]).toMatchObject({ name: "TB cơm chiên", quantity: 2, status: "DRAFT" });
    expect(bill2.guestCount).toBe(2);
    // Chọn đúng bàn đang ngồi mà không chọn hóa đơn nhận: phải dùng Tách hóa đơn
    await expect(
      splitOrder(actor, o.id, null, {
        lines: [{ itemId: r.itemIds[0], quantity: 1 }],
        target: { kind: "table", tableId: o.tableId },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await splitOrder(actor, o.id, null, {
      lines: [{ itemId: r.itemIds[0], quantity: 1 }],
      target: { kind: "table", tableId: o.tableId, orderId: res.targetOrderId },
    });
    expect((await getOrder(actor.branchId, res.targetOrderId)).totals.itemsTotal).toBe(
      95000 * 2 + 165000,
    );
  });

  it("tách qua API có mã chống trùng: bấm hai lần chỉ tạo một đơn mới", async () => {
    await resetUser("mai");
    const token = await loginAs("mai", "1111");
    const o = await newOrder();
    const r = await addItems(actor, o.id, null, [{ productId: ids.beer, quantity: 3 }]);
    const call = () =>
      splitRoute.POST(
        request(`/api/orders/${o.id}/split`, {
          token,
          headers: { "idempotency-key": `split-${o.id}` },
          body: { lines: [{ itemId: r.itemIds[0], quantity: 1 }], target: { kind: "bill" } },
        }),
        params({ id: o.id }),
      );
    const a = (await (await call()).json()) as { targetOrderId: string };
    const b = (await (await call()).json()) as { targetOrderId: string };
    expect(b.targetOrderId).toBe(a.targetOrderId);
    expect((await getOrder(actor.branchId, o.id)).items[0].quantity).toBe(2);
  });

  it("T1B.1 chuyển, ghép, tách theo tổ hợp ngẫu nhiên: tổng tiền hàng của mọi đơn trước và sau bằng nhau", async () => {
    // Bộ sinh số ngẫu nhiên có hạt giống cố định để chạy lại ra đúng chuỗi thao tác
    let seed = 20261215;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
    const products = [ids.beef, ids.rice, ids.beer];
    const orderIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const o = await newOrder(1 + Math.floor(rand() * 6));
      orderIds.push(o.id);
      for (let k = 0; k < 3; k++) {
        await addItems(actor, o.id, null, [
          { productId: pick(products), quantity: 1 + Math.floor(rand() * 5) },
        ]);
        if (rand() < 0.6) await sendToKitchen(actor, o.id, null);
      }
    }
    const sum = async () => {
      const rows = await prisma.order.findMany({ where: { id: { in: orderIds } } });
      return {
        items: rows.reduce((s, r) => s + r.itemsTotal, 0),
        total: rows.reduce((s, r) => s + r.total, 0),
      };
    };
    const start = await sum();
    let done = 0;
    for (let step = 0; step < 30; step++) {
      const open = await prisma.order.findMany({
        where: { id: { in: orderIds }, status: "OPEN" },
        include: { items: { where: { parentId: null, status: { not: "CANCELLED" } } } },
      });
      const o = pick(open);
      const op = rand();
      try {
        if (op < 0.2) {
          await moveTable(actor, o.id, null, {
            toTableId: freeTable(),
            fromTableId: (await tablesOf(o.id))[0],
          });
        } else if (op < 0.35 && open.length > 2) {
          const target = pick(open.filter((x) => x.id !== o.id));
          await mergeOrders(actor, target.id, null, {
            sourceOrderIds: [o.id],
            keepTables: rand() < 0.5,
          });
        } else {
          const line = pick(o.items);
          const max = Number(line.quantity);
          const qty = 1 + Math.floor(rand() * max);
          const toBill = rand() < 0.4;
          const busy = open.filter((x) => x.id !== o.id);
          const res = await splitOrder(actor, o.id, null, {
            lines: [{ itemId: line.id, quantity: qty }],
            target: toBill
              ? { kind: "bill" }
              : {
                  kind: "table",
                  tableId:
                    rand() < 0.5 || busy.length === 0
                      ? freeTable()
                      : (await tablesOf(pick(busy).id))[0],
                },
          });
          if (!orderIds.includes(res.targetOrderId)) orderIds.push(res.targetOrderId);
        }
        done++;
      } catch (e) {
        // Chỉ chấp nhận lỗi quy tắc (ví dụ tách hết món của đơn); lỗi khác là lỗi thật
        expect((e as { code?: string }).code).toMatch(/RULE_VIOLATION|BAD_REQUEST/);
      }
      const now = await sum();
      expect(now.items).toBe(start.items);
      expect(now.total).toBe(start.total);
    }
    expect(done).toBeGreaterThan(15);
  });
});
