import { closePaymentRequest } from "@/modules/payments/request-state";
import { isService } from "@/modules/extensions/session";
import "server-only";
import { z } from "zod";
import { transaction, type Tx } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { badRequest, conflict, ruleViolation } from "@/lib/errors";
import { mulRatio } from "@/lib/money";
import { milliToDecimalString, toMilli, type Milli } from "@/lib/quantity";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { formatDocCode, nextSequence } from "@/modules/sequences/sequences";
import { getSettings } from "@/modules/settings/settings";
import { runIdempotent } from "@/modules/system/idempotency";
import { createKitchenTickets, queueKitchenPrint } from "./kitchen";
import { flowStatus, readyOf } from "@/modules/kitchen/progress";
import { appOrderName, awayOrderName, type OrderNameParts } from "./label";
import { lockOrder, notify, recalcOrder } from "./orders";
import { adjustmentText, syncAutoSurcharges } from "./surcharges";
import { MAX_ORDER_TABLES, orderedSeats } from "./seating";

// Thao tác bàn (1B.1, KE-HOACH 5.7): chuyển bàn, đổi loại đơn, ghép đơn, một đơn nhiều bàn,
// tách bàn, tách hóa đơn. Nguyên tắc chung:
// - Chỉ làm trên đơn đang mở và chưa thu đồng nào; đơn đã thu một phần chỉ được làm đơn đích khi ghép.
// - Món giữ nguyên trạng thái bếp, bếp không làm lại; bếp nhận phiếu báo nếu bật trong cài đặt.
// - Tiền hàng của mọi đơn trước và sau bằng nhau (T1B.1); mỗi thao tác ghi nhật ký.

const id = z.string().length(26);
const qtySchema = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    const m = toMilli(v);
    if (m <= 0) throw new Error();
    return m;
  } catch {
    ctx.addIssue({ code: "custom", message: "Số lượng không hợp lệ" });
    return z.NEVER;
  }
});

/** Món đã gửi bếp nhưng chưa ra món: bếp cần biết khi món đổi bàn. */
const KITCHEN_PENDING = ["SENT", "PREPARING", "READY"] as const;
/** Dòng còn tính tiền (không tính dòng đã hủy, món QR chờ xác nhận). */
const COUNTED = ["DRAFT", "SENT", "PREPARING", "READY", "SERVED"] as const;

type Locked = Awaited<ReturnType<typeof lockOrder>>;

function assertUnpaid(o: { code: string; paidTotal: number }, what: string) {
  if (o.paidTotal > 0)
    throw ruleViolation(
      `Đơn ${o.code} đã thu tiền một phần nên không ${what} được. Đơn này chỉ nhận ghép đơn khác vào.`,
    );
}

async function seatsOf(tx: Tx, orderId: string) {
  return tx.orderTable.findMany({
    where: { orderId, releasedAt: null },
    include: { table: { select: { id: true, name: true } } },
    orderBy: { joinedAt: "asc" },
  });
}

/** Đơn từ app là một đơn riêng: không xếp bàn, ghép, tách, đổi loại (2.7.1, quyết định 78). */
function assertNotApp(o: Locked, what: string) {
  if (o.appOrderCode)
    throw ruleViolation(`Đơn ${appOrderName(o)} là đơn từ app, không ${what} được`);
}

/** Tên chỗ ngồi của đơn để ghi nhật ký và phiếu báo: "Bàn 3", "Bàn 9 + 10", "Mang về #12". */
function placeOf(o: OrderNameParts, seats: { table: { name: string } }[]) {
  if (seats.length) return seats.map((s) => s.table.name).join(" + ");
  return awayOrderName(o);
}

/** Khóa các bàn (hai máy cùng thao tác thì máy sau thấy đúng trạng thái), trả về đơn đang mở trên bàn. */
async function lockTables(tx: Tx, branchId: string, tableIds: string[]) {
  const unique = [...new Set(tableIds)];
  const tables = await tx.diningTable.findMany({
    where: { id: { in: unique }, branchId, deletedAt: null, active: true },
  });
  if (tables.length !== unique.length) throw badRequest("Bàn đã ngừng dùng");
  await tx.$queryRaw`SELECT id FROM tables WHERE id IN (${Prisma.join(unique)}) FOR UPDATE`;
  const busy = await tx.orderTable.findMany({
    where: { tableId: { in: unique }, releasedAt: null, order: { status: "OPEN" } },
    include: { order: { select: { id: true, code: true, paidTotal: true } } },
  });
  return { tables, busy };
}

function busyTable(name: string, busy: { orderId: string; order: { code: string } }[]) {
  return conflict(`${name} đang có khách (đơn ${busy.map((b) => b.order.code).join(", ")})`, {
    orderIds: busy.map((b) => b.orderId),
  });
}

export async function noticeOn(branchId: string, override: boolean | undefined) {
  if (override !== undefined) return override;
  return (await getSettings(branchId))["kitchen.tableNotice"];
}

/**
 * Phiếu báo cho bếp (1B.1.9): chỉ in ở khu có món đang chờ làm hoặc chờ mang ra của các dòng này.
 * Món chưa gửi hoặc đã ra món thì bếp không cần biết.
 */
export async function kitchenNotice(
  tx: Tx,
  actor: AuditActor,
  orderId: string,
  parentIds: string[],
  message: string,
) {
  if (parentIds.length === 0) return [];
  const parents = await tx.orderItem.findMany({
    where: { id: { in: parentIds }, parentId: null, status: { in: [...KITCHEN_PENDING] } },
    include: { children: { select: { id: true } } },
  });
  const ids = parents.flatMap((p) => (p.children.length ? p.children.map((c) => c.id) : [p.id]));
  return createKitchenTickets(tx, actor, orderId, ids, "NOTICE", message);
}

export async function pendingParents(tx: Tx, orderId: string) {
  const rows = await tx.orderItem.findMany({
    where: { orderId, parentId: null, status: { in: [...KITCHEN_PENDING] } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

async function nextSortOrder(tx: Tx, orderId: string) {
  const edge = await tx.orderItem.aggregate({ where: { orderId }, _max: { sortOrder: true } });
  return (edge._max.sortOrder ?? 0) + 1;
}

/** Mốc in tạm tính sớm nhất của các đơn góp món vào một đơn (2.10.3). */
function earliest(times: (Date | null)[]) {
  const list = times.filter((t): t is Date => !!t).map((t) => t.getTime());
  return list.length ? new Date(Math.min(...list)) : null;
}

async function newOrderRow(
  tx: Tx,
  actor: AuditActor,
  data: {
    type: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
    tableIds: string[];
    guestCount: number;
    businessDay: string;
    staffId: string | null;
    customerId: string | null;
    openedAt: Date;
    queueNumber: number | null;
    // Đơn tách ra giữ kênh, bảng giá đã chọn (2.6.4) và mốc in tạm tính đầu tiên (2.10.3) của đơn gốc
    from: Pick<Locked, "channelId" | "priceListMode" | "priceListId" | "firstProvisionalAt">;
  },
) {
  const n = await nextSequence(actor.branchId, "DH", "", tx);
  return tx.order.create({
    data: {
      branchId: actor.branchId,
      code: formatDocCode("DH", n),
      type: data.type,
      businessDay: data.businessDay,
      guestCount: data.guestCount,
      staffId: data.staffId,
      createdBy: actor.userId,
      customerId: data.customerId,
      openedAt: data.openedAt,
      queueNumber: data.queueNumber,
      channelId: data.from.channelId,
      priceListMode: data.from.priceListMode,
      priceListId: data.from.priceListId,
      firstProvisionalAt: data.from.firstProvisionalAt,
      tables: { create: data.tableIds.map((tableId) => ({ tableId })) },
    },
  });
}

const qtyLabel = (m: Milli) => (m / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 3 });

// ───────────────────────────── Chuyển bàn, một đơn nhiều bàn ─────────────────────────────

export const moveTableSchema = z.union([
  // Giữ tương thích với thao tác chuyển hoặc ghép một bàn trên POS.
  z.object({
    toTableId: id,
    toTableIds: z.never().optional(),
    fromTableId: id.nullable().optional(),
    mode: z.enum(["move", "attach"]).default("move"),
    notifyKitchen: z.boolean().optional(),
  }),
  z.object({
    mode: z.enum(["attach", "moveAll"]),
    toTableIds: z.array(id).min(1).max(MAX_ORDER_TABLES),
    toTableId: z.never().optional(),
    fromTableId: z.never().optional(),
    notifyKitchen: z.boolean().optional(),
  }),
]);

/**
 * move đổi một bàn, moveAll chuyển cả đơn sang nhóm bàn mới, attach giữ tất cả bàn cũ.
 * Bàn đích đang có khách thì báo CONFLICT kèm mã các đơn trên bàn đó để màn hình hỏi ghép.
 */
export async function moveTable(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: z.input<typeof moveTableSchema>,
) {
  const input = moveTableSchema.parse(raw);
  const targetIds = input.toTableIds ?? [input.toTableId];
  if (new Set(targetIds).size !== targetIds.length) throw badRequest("Không chọn trùng bàn");
  const moving = input.mode !== "attach";
  const notice = moving && (await noticeOn(actor.branchId, input.notifyKitchen));
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    assertNotApp(order, "xếp bàn");
    if (order.type !== "DINE_IN")
      throw ruleViolation("Đơn mang về chưa ngồi bàn. Dùng Đổi sang tại bàn.");
    if (moving) assertUnpaid(order, "chuyển bàn");
    const seats = await seatsOf(tx, orderId);
    if (seats.some((s) => targetIds.includes(s.tableId)))
      throw badRequest("Đơn đang ngồi bàn này rồi");
    if (input.mode === "attach" && seats.length + targetIds.length > MAX_ORDER_TABLES)
      throw badRequest(`Mỗi đơn ghép tối đa ${MAX_ORDER_TABLES} bàn`);
    // Khóa mọi bàn đích trước khi trả bàn cũ. Nếu một bàn bận, không đổi chỗ của ai.
    const { tables, busy } = await lockTables(tx, actor.branchId, targetIds);
    if (busy.length) {
      const occupied = tables.find((t) => t.id === busy[0].tableId)!;
      throw busyTable(
        occupied.name,
        busy.filter((b) => b.tableId === occupied.id),
      );
    }
    const before = placeOf(order, seats);
    if (input.mode === "move") {
      const from = input.fromTableId
        ? seats.find((s) => s.tableId === input.fromTableId)
        : seats.length === 1
          ? seats[0]
          : null;
      if (!from)
        throw badRequest(
          seats.length > 1 ? "Đơn ngồi nhiều bàn: chọn bàn cần chuyển" : "Đơn không ngồi bàn này",
        );
      await tx.orderTable.update({ where: { id: from.id }, data: { releasedAt: new Date() } });
      // Bàn mới đứng đúng chỗ bàn cũ, kể cả khi đổi bàn chính.
      await tx.orderTable.create({
        data: { orderId, tableId: input.toTableId, joinedAt: from.joinedAt },
      });
    } else {
      if (input.mode === "moveAll") {
        // Một bàn có thể tách nhiều hóa đơn. Chỉ trả chỗ của đơn đang chuyển.
        await tx.orderTable.updateMany({
          where: { orderId, releasedAt: null },
          data: { releasedAt: new Date() },
        });
      }
      await tx.orderTable.createMany({
        data: orderedSeats(
          targetIds,
          input.mode === "attach" ? seats.at(-1)?.joinedAt : undefined,
        ).map((seat) => ({ orderId, ...seat })),
      });
    }
    // Thu khác theo khu vực bàn (1B.2.4) áp lại theo bàn mới
    if (await syncAutoSurcharges(tx, orderId)) await recalcOrder(tx, orderId);
    const after = placeOf(order, await seatsOf(tx, orderId));
    const ticketIds = notice
      ? await kitchenNotice(
          tx,
          actor,
          orderId,
          await pendingParents(tx, orderId),
          `${before} chuyển sang ${after}`,
        )
      : [];
    await writeAudit(tx, actor, {
      action: moving ? "order.move_table" : "order.attach_table",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { ban: before },
      after: { ban: after },
    });
    return { version: order.version, ticketIds };
  });
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  notify(actor.branchId, orderId, result.version, true);
  return { version: result.version };
}

/** Bỏ một bàn khỏi đơn ngồi nhiều bàn (1B.1.4): bàn đó trở về trống, đơn còn ở các bàn khác. */
export async function detachTable(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  tableId: string,
) {
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const seats = await seatsOf(tx, orderId);
    const seat = seats.find((s) => s.tableId === tableId);
    if (!seat) throw badRequest("Đơn không ngồi bàn này");
    if (seats.length < 2)
      throw ruleViolation("Đơn chỉ còn một bàn, không bỏ được. Muốn đổi bàn thì dùng Chuyển bàn.");
    await tx.orderTable.update({ where: { id: seat.id }, data: { releasedAt: new Date() } });
    if (await syncAutoSurcharges(tx, orderId)) await recalcOrder(tx, orderId);
    await writeAudit(tx, actor, {
      action: "order.detach_table",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { ban: placeOf(order, seats) },
      after: {
        ban: placeOf(
          order,
          seats.filter((s) => s.id !== seat.id),
        ),
        bo_ban: seat.table.name,
      },
    });
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version, true);
  return result;
}

// ───────────────────────────── Đổi loại đơn ─────────────────────────────

export const changeTypeSchema = z.object({
  type: z.enum(["DINE_IN", "TAKEAWAY"]),
  tableId: id.nullable().optional(), // bắt buộc khi đổi sang tại bàn
  notifyKitchen: z.boolean().optional(),
});

/**
 * Đổi loại đơn giữa tại bàn và mang về (1B.1.2). Sang mang về: bàn trở về trống, đơn nhận số thứ tự
 * nếu chưa có. Sang tại bàn: ngồi vào một bàn trống.
 */
export async function changeOrderType(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: z.input<typeof changeTypeSchema>,
) {
  const input = changeTypeSchema.parse(raw);
  const notice = await noticeOn(actor.branchId, input.notifyKitchen);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    assertNotApp(order, "đổi loại");
    if (order.type === input.type) throw badRequest("Đơn đã là loại này");
    assertUnpaid(order, "đổi loại đơn");
    const seats = await seatsOf(tx, orderId);
    const before = placeOf(order, seats);
    const now = new Date();
    let queueNumber = order.queueNumber;
    if (input.type === "TAKEAWAY") {
      await tx.orderTable.updateMany({
        where: { orderId, releasedAt: null },
        data: { releasedAt: now },
      });
      queueNumber ??= await nextSequence(actor.branchId, "STT", order.businessDay, tx);
    } else {
      if (!input.tableId) throw badRequest("Chưa chọn bàn");
      const { tables, busy } = await lockTables(tx, actor.branchId, [input.tableId]);
      if (busy.length) throw busyTable(tables[0].name, busy);
      await tx.orderTable.create({ data: { orderId, tableId: input.tableId } });
    }
    await tx.order.update({ where: { id: orderId }, data: { type: input.type, queueNumber } });
    const after = placeOf({ ...order, queueNumber }, await seatsOf(tx, orderId));
    const ticketIds = notice
      ? await kitchenNotice(
          tx,
          actor,
          orderId,
          await pendingParents(tx, orderId),
          `${before} chuyển sang ${after}`,
        )
      : [];
    await writeAudit(tx, actor, {
      action: "order.change_type",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { loai: order.type === "DINE_IN" ? "Tại bàn" : "Mang về", ban: before },
      after: { loai: input.type === "DINE_IN" ? "Tại bàn" : "Mang về", ban: after },
    });
    // Thu khác theo loại đơn, khu vực bàn (1B.2.4) áp lại, rồi tính lại tiền
    await syncAutoSurcharges(tx, orderId);
    await recalcOrder(tx, orderId);
    return { version: order.version, ticketIds };
  });
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  notify(actor.branchId, orderId, result.version, true);
  return { version: result.version };
}

// ───────────────────────────── Ghép đơn ─────────────────────────────

export const mergeSchema = z.object({
  sourceOrderIds: z.array(id).min(1).max(20),
  // false: bàn nguồn trở về trống; true: bàn nguồn gắn vào đơn đích (nhóm khách ngồi nhiều bàn)
  keepTables: z.boolean().default(false),
  notifyKitchen: z.boolean().optional(),
});

/**
 * Ghép đơn (1B.1.3): toàn bộ món của các đơn nguồn chuyển sang đơn đích, giữ nguyên trạng thái bếp.
 * Đơn nguồn đóng với trạng thái "đã ghép" và ghi đơn đích. Đơn đích được phép đã thu một phần.
 */
export async function mergeOrders(
  actor: AuditActor,
  targetId: string,
  version: number | null,
  raw: z.input<typeof mergeSchema>,
  idempotencyKey?: string | null,
) {
  const input = mergeSchema.parse(raw);
  const notice = await noticeOn(actor.branchId, input.notifyKitchen);
  const req = { targetId, version, input };
  const result = await runIdempotent(idempotencyKey, actor, "order.merge", req, async (tx) => {
    const ids = [targetId, ...input.sourceOrderIds];
    if (new Set(ids).size !== ids.length)
      throw badRequest("Đơn nguồn bị trùng hoặc trùng với đơn đích");
    // Khóa theo cùng một thứ tự để hai máy ghép chéo nhau không khóa chéo
    const locked = new Map<string, Locked>();
    for (const oid of [...ids].sort()) {
      locked.set(oid, await lockOrder(tx, actor.branchId, oid, oid === targetId ? version : null));
    }
    const target = locked.get(targetId)!;
    const sources = input.sourceOrderIds.map((s) => locked.get(s)!);
    for (const o of [target, ...sources]) assertNotApp(o, "ghép");
    if (await tx.onlineOrder.count({ where: { branchId: actor.branchId, orderId: { in: ids } } }))
      throw ruleViolation("Đơn online cần thanh toán và giao riêng, không thể ghép đơn");
    for (const s of sources) assertUnpaid(s, "ghép vào đơn khác");
    // Giảm giá cả đơn của đơn nguồn không đi theo món: bắt bỏ trước để thu ngân biết (KE-HOACH 5.7)
    const discounted = await tx.orderDiscount.findMany({
      where: { orderId: { in: sources.map((s) => s.id) } },
    });
    if (discounted.length)
      throw ruleViolation(
        `Đơn ${sources
          .filter((s) => discounted.some((d) => d.orderId === s.id))
          .map((s) => s.code)
          .join(", ")} đang có giảm giá cả đơn. Bỏ giảm giá trước khi ghép.`,
      );

    if (await tx.reservation.count({ where: { orderId: { in: sources.map((s) => s.id) } } }))
      throw ruleViolation("Chọn đơn đặt bàn làm đơn đích để giữ tiền cọc");
    const targetSeats = await seatsOf(tx, targetId);
    const targetPlaceBefore = placeOf(target, targetSeats);
    const seatIds = new Set(targetSeats.map((s) => s.tableId));
    const now = new Date();
    let next = await nextSortOrder(tx, targetId);
    let guests = target.guestCount;
    let customerId = target.customerId;
    const notes = target.note ? [target.note] : [];
    const moved: string[] = [];
    const sourcePlaces: string[] = [];
    // Đơn nguồn ngồi cùng bàn với đơn đích (hai hóa đơn một bàn) thì món không đổi chỗ, bếp không cần báo
    const noticeItems: string[] = [];
    const noticePlaces: string[] = [];
    let keptTables = 0;

    for (const s of sources) {
      const seats = await seatsOf(tx, s.id);
      sourcePlaces.push(placeOf(s, seats));
      const samePlace =
        s.type === target.type &&
        seats.length > 0 &&
        seats.every((x) => targetSeats.some((t) => t.tableId === x.tableId));
      const edge = await tx.orderItem.aggregate({
        where: { orderId: s.id },
        _min: { sortOrder: true },
        _max: { sortOrder: true },
      });
      if (edge._min.sortOrder !== null && edge._max.sortOrder !== null) {
        const offset = next - edge._min.sortOrder;
        const parents = await tx.orderItem.findMany({
          where: { orderId: s.id, parentId: null },
          select: { id: true },
        });
        moved.push(...parents.map((p) => p.id));
        if (!samePlace) noticeItems.push(...parents.map((p) => p.id));
        await tx.orderItem.updateMany({
          where: { orderId: s.id },
          data: { orderId: targetId, sortOrder: { increment: offset } },
        });
        next = edge._max.sortOrder + offset + 1;
      }
      if (!samePlace) noticePlaces.push(placeOf(s, seats));
      await tx.itemReturn.updateMany({ where: { orderId: s.id }, data: { orderId: targetId } });
      await tx.orderTable.updateMany({
        where: { orderId: s.id, releasedAt: null },
        data: { releasedAt: now },
      });
      if (input.keepTables) {
        for (const seat of seats) {
          if (seatIds.has(seat.tableId)) continue;
          seatIds.add(seat.tableId);
          keptTables += 1;
          await tx.orderTable.create({
            data: { orderId: targetId, tableId: seat.tableId, joinedAt: now },
          });
        }
      }
      guests += s.guestCount;
      customerId ??= s.customerId;
      if (s.note) notes.push(s.note);
      await tx.order.update({
        where: { id: s.id },
        data: { status: "MERGED", mergedIntoId: targetId },
      });
      await closePaymentRequest(tx, s.id, "MERGED");
      await recalcOrder(tx, s.id);
    }

    await tx.order.update({
      where: { id: targetId },
      data: {
        guestCount: Math.min(guests, 500),
        customerId,
        note: notes.join(" · ").slice(0, 500) || null,
        firstProvisionalAt: earliest([target, ...sources].map((o) => o.firstProvisionalAt)),
        // Đơn mang về nhận thêm bàn thì thành đơn tại bàn
        ...(target.type === "TAKEAWAY" && keptTables ? { type: "DINE_IN" as const } : {}),
      },
    });
    await syncAutoSurcharges(tx, targetId);
    const totals = await recalcOrder(tx, targetId);
    const targetPlace = placeOf(target, await seatsOf(tx, targetId));
    const ticketIds = notice
      ? await kitchenNotice(
          tx,
          actor,
          targetId,
          noticeItems,
          `${noticePlaces.join(", ")} ghép vào ${targetPlaceBefore}`,
        )
      : [];
    for (const [i, s] of sources.entries()) {
      await writeAudit(tx, actor, {
        action: "order.merge",
        entityType: "order",
        entityId: s.id,
        entityLabel: `Đơn ${s.code}`,
        before: { ban: sourcePlaces[i], tong: s.total },
        after: { ghep_vao: `${targetPlaceBefore} · ${target.code}` },
      });
    }
    await writeAudit(tx, actor, {
      action: "order.merge",
      entityType: "order",
      entityId: targetId,
      entityLabel: `Đơn ${target.code}`,
      before: { ban: targetPlaceBefore, tong: target.total },
      after: {
        nhan_tu: sources.map((s, i) => `${sourcePlaces[i]} · ${s.code}`).join(", "),
        ban: targetPlace,
        giu_ban_nguon: input.keepTables,
        tong: totals.total,
      },
    });
    return {
      version: target.version,
      sources: sources.map((s) => ({ id: s.id, version: s.version })),
      ticketIds,
    };
  });
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  for (const s of result.sources) notify(actor.branchId, s.id, s.version);
  notify(actor.branchId, targetId, result.version, true);
  return { version: result.version, orderId: targetId };
}

// ───────────────────────────── Tách bàn, tách hóa đơn ─────────────────────────────

export const splitSchema = z.object({
  lines: z
    .array(z.object({ itemId: id, quantity: qtySchema }))
    .min(1, "Chọn món cần tách")
    .max(100),
  target: z.discriminatedUnion("kind", [
    // Tách bàn: bàn trống thì tạo đơn mới, bàn có khách thì nhập vào đơn của bàn đó
    z.object({ kind: z.literal("table"), tableId: id, orderId: id.nullable().optional() }),
    // Tách hóa đơn: đơn mới ở cùng bàn
    z.object({ kind: z.literal("bill") }),
  ]),
  // Số khách đi theo phần món tách (đơn gốc giảm tương ứng, tối thiểu 1)
  guests: z.number().int().min(0).max(500).default(0),
  notifyKitchen: z.boolean().optional(),
});

/**
 * Tách bàn (1B.1.5) và tách hóa đơn cùng bàn (1B.1.6) theo quy tắc 1B.1.7:
 * tách một phần số lượng thì dòng gốc giữ phần còn lại, dòng mới ghi nhớ tách từ dòng nào;
 * combo và món theo cân chỉ tách nguyên dòng; topping, ghi chú, giảm giá từng món đi theo món
 * (tách một phần thì giảm giá chia theo số lượng); khách hàng của đơn gốc sao sang đơn mới.
 * Đơn gốc phải còn ít nhất một món.
 */
export async function splitOrder(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: z.input<typeof splitSchema>,
  idempotencyKey?: string | null,
) {
  const input = splitSchema.parse(raw);
  const toTable = input.target.kind === "table";
  const notice = toTable && (await noticeOn(actor.branchId, input.notifyKitchen));
  const req = { orderId, version, input };
  const result = await runIdempotent(idempotencyKey, actor, "order.split", req, async (tx) => {
    const source = await lockOrder(tx, actor.branchId, orderId, version);
    assertNotApp(source, "tách");
    assertUnpaid(source, "tách");
    const items = await tx.orderItem.findMany({
      where: { orderId, parentId: null },
      include: { children: { select: { id: true } }, modifiers: true },
    });
    const picks = new Map<string, Milli>();
    for (const l of input.lines) {
      if (picks.has(l.itemId)) throw badRequest("Một món được chọn hai lần");
      picks.set(l.itemId, l.quantity);
    }
    const plan: { item: (typeof items)[number]; qty: Milli; billable: Milli }[] = [];
    for (const [itemId, qty] of picks) {
      const item = items.find((i) => i.id === itemId);
      if (!item || !(COUNTED as readonly string[]).includes(item.status))
        throw badRequest("Món không còn trong đơn hoặc đã hủy");
      const billable = toMilli(item.quantity) - toMilli(item.returnedQty);
      if (qty !== billable && (await isService(tx, item.id)))
        throw badRequest("Không tách lẻ dòng dịch vụ");
      if (qty > billable)
        throw badRequest(`${item.name}: chỉ còn ${qtyLabel(billable)} ${item.unit} để tách`);
      if ((item.byWeight || item.children.length) && qty !== billable)
        throw ruleViolation(`${item.name}: combo và món theo cân chỉ tách nguyên dòng`);
      plan.push({ item, qty, billable });
    }
    const left = items.some((i) => {
      if (!(COUNTED as readonly string[]).includes(i.status)) return false;
      const billable = toMilli(i.quantity) - toMilli(i.returnedQty);
      return billable - (picks.get(i.id) ?? 0) > 0;
    });
    if (!left)
      throw ruleViolation(
        "Phải để lại ít nhất một món ở đơn gốc. Muốn chuyển cả đơn thì dùng Chuyển bàn hoặc Ghép bàn.",
      );

    // Đơn nhận món
    const sourceSeats = await seatsOf(tx, orderId);
    const sourcePlace = placeOf(source, sourceSeats);
    const guests = Math.min(input.guests, Math.max(0, source.guestCount - 1));
    let target: { id: string; code: string; version: number; total: number } | null = null;
    let created = false;
    if (input.target.kind === "table") {
      const { tableId, orderId: wanted } = input.target;
      const { tables, busy } = await lockTables(tx, actor.branchId, [tableId]);
      const others = busy.filter((b) => b.orderId !== orderId);
      if (sourceSeats.some((s) => s.tableId === tableId) && !wanted)
        throw badRequest("Món vẫn ở bàn này thì chọn Tách hóa đơn");
      if (others.length === 0) {
        if (wanted) throw badRequest("Hóa đơn nhận món không còn mở");
        const row = await newOrderRow(tx, actor, {
          type: "DINE_IN",
          tableIds: [tableId],
          guestCount: Math.max(1, guests),
          businessDay: source.businessDay,
          staffId: source.staffId,
          customerId: source.customerId,
          openedAt: source.openedAt,
          queueNumber: null,
          from: source,
        });
        target = { id: row.id, code: row.code, version: row.version, total: 0 };
        created = true;
      } else {
        const pick = wanted
          ? others.find((b) => b.orderId === wanted)
          : others.length === 1
            ? others[0]
            : null;
        if (!pick)
          throw badRequest(`${tables[0].name} có nhiều hóa đơn: chọn hóa đơn nhận món`, {
            orderIds: others.map((b) => b.orderId),
          });
        assertUnpaid(pick.order, "nhận món tách");
        const locked = await lockOrder(tx, actor.branchId, pick.orderId, null);
        await tx.order.update({
          where: { id: locked.id },
          data: {
            guestCount: Math.min(500, locked.guestCount + guests),
            firstProvisionalAt: earliest([locked.firstProvisionalAt, source.firstProvisionalAt]),
          },
        });
        target = {
          id: locked.id,
          code: locked.code,
          version: locked.version,
          total: locked.total,
        };
      }
    } else {
      const row = await newOrderRow(tx, actor, {
        type: source.type,
        tableIds: sourceSeats.map((s) => s.tableId),
        guestCount: Math.max(1, guests),
        businessDay: source.businessDay,
        staffId: source.staffId,
        customerId: source.customerId,
        openedAt: source.openedAt,
        queueNumber: source.queueNumber,
        from: source,
      });
      target = { id: row.id, code: row.code, version: row.version, total: 0 };
      created = true;
    }
    if (guests > 0) {
      await tx.order.update({
        where: { id: orderId },
        data: { guestCount: Math.max(1, source.guestCount - guests) },
      });
    }
    // Giảm giá cả đơn khi tách (KE-HOACH 5.7): theo % áp cho cả đơn mới; theo số tiền ở lại đơn gốc
    let discountNotice: string | null = null;
    const srcDiscount = await tx.orderDiscount.findUnique({ where: { orderId } });
    if (srcDiscount?.type === "PERCENT" && created) {
      await tx.orderDiscount.create({
        data: {
          orderId: target.id,
          type: srcDiscount.type,
          value: srcDiscount.value,
          reason: srcDiscount.reason,
          createdBy: srcDiscount.createdBy,
          approvedBy: srcDiscount.approvedBy,
        },
      });
    } else if (srcDiscount?.type === "PERCENT") {
      discountNotice = `Món tách sang đơn ${target.code} không còn giảm ${adjustmentText(
        "PERCENT",
        srcDiscount.value,
      )} của đơn ${source.code}. Đơn ${target.code} giữ giảm giá của chính nó.`;
    } else if (srcDiscount) {
      discountNotice = `Giảm giá ${adjustmentText(
        "AMOUNT",
        srcDiscount.value,
      )} vẫn ở đơn ${source.code}. Kiểm tra lại số tiền giảm của hai đơn.`;
    }
    if (created) await syncAutoSurcharges(tx, target.id);

    // Chuyển món: cả dòng thì đổi đơn của dòng (kèm món con combo); một phần thì tách dòng
    let next = await nextSortOrder(tx, target.id);
    const movedIds: string[] = [];
    const text: string[] = [];
    for (const { item, qty, billable } of plan) {
      text.push(`${qtyLabel(qty)} ${item.name}`);
      if (qty === billable) {
        await tx.orderItem.updateMany({
          where: { OR: [{ id: item.id }, { parentId: item.id }] },
          data: { orderId: target.id, sortOrder: next++ },
        });
        await tx.itemReturn.updateMany({
          where: { itemId: item.id },
          data: { orderId: target.id },
        });
        movedIds.push(item.id);
        continue;
      }
      const quantity = toMilli(item.quantity);
      const served = toMilli(item.servedQty);
      const newServed = Math.min(qty, served);
      // Phần bếp đã xong đi theo phần tách trước, như phần đã ra món (2.3.3)
      const ready = readyOf({
        status: item.status,
        quantity,
        readyQty: toMilli(item.readyQty),
        servedQty: served,
      });
      const newReady = Math.min(qty, ready);
      // Giảm theo số tiền chia theo số lượng; theo % thì hàm tính tiền tính lại cho từng dòng
      const discount = item.discount ? mulRatio(item.discount, qty, billable) : 0;
      const kitchenStatus = (KITCHEN_PENDING as readonly string[]).includes(item.status);
      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          quantity: milliToDecimalString(quantity - qty),
          servedQty: milliToDecimalString(served - newServed),
          readyQty: milliToDecimalString(ready - newReady),
          ...(kitchenStatus
            ? {
                status: flowStatus(
                  item.status,
                  quantity - qty,
                  ready - newReady,
                  served - newServed,
                ),
              }
            : {}),
          discount: item.discount - discount,
        },
      });
      const copy = await tx.orderItem.create({
        data: {
          orderId: target.id,
          productId: item.productId,
          variantId: item.variantId,
          splitFromId: item.id,
          name: item.name,
          unit: item.unit,
          unitPrice: item.unitPrice,
          quantity: milliToDecimalString(qty),
          modifierTotal: item.modifierTotal,
          discount,
          discountRate: item.discountRate,
          discountReason: item.discountReason,
          discountBy: item.discountBy,
          discountApprovedBy: item.discountApprovedBy,
          originalPrice: item.originalPrice,
          priceReason: item.priceReason,
          priceListId: item.priceListId,
          listedPrice: item.listedPrice,
          taxRateCode: item.taxRateCode,
          taxRateBp: item.taxRateBp,
          stationId: item.stationId,
          note: item.note,
          priority: item.priority,
          takeaway: item.takeaway,
          // Giữ nguyên trạng thái bếp (T1B.2); phần tách đã ra hết thì là "đã ra món"
          status: kitchenStatus ? flowStatus(item.status, qty, newReady, newServed) : item.status,
          source: item.source,
          kitchenTicketId: item.kitchenTicketId,
          sentAt: item.sentAt,
          startedAt: item.startedAt,
          readyAt: item.readyAt,
          remindedAt: item.remindedAt,
          servedQty: milliToDecimalString(newServed),
          readyQty: milliToDecimalString(newReady),
          sortOrder: next++,
          createdBy: item.createdBy,
          modifiers: {
            create: item.modifiers.map((m) => ({
              modifierId: m.modifierId,
              groupName: m.groupName,
              name: m.name,
              price: m.price,
              quantity: m.quantity,
            })),
          },
        },
      });
      movedIds.push(copy.id);
    }
    const sourceTotals = await recalcOrder(tx, orderId);
    const targetTotals = await recalcOrder(tx, target.id);
    const targetPlace = placeOf(
      {
        type: source.type,
        queueNumber: input.target.kind === "bill" ? source.queueNumber : null,
        code: target.code,
      },
      await seatsOf(tx, target.id),
    );
    // Tách sang hóa đơn khác ở cùng bàn: món không đổi chỗ, bếp không cần báo
    const dest = input.target;
    const samePlace = dest.kind === "table" && sourceSeats.some((s) => s.tableId === dest.tableId);
    const ticketIds =
      notice && !samePlace
        ? await kitchenNotice(
            tx,
            actor,
            target.id,
            movedIds,
            `${sourcePlace} tách món sang ${targetPlace}`,
          )
        : [];
    const what = input.target.kind === "bill" ? "Tách hóa đơn" : "Tách bàn";
    await writeAudit(tx, actor, {
      action: "order.split",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${source.code}`,
      before: { ban: sourcePlace, tong: source.total },
      after: {
        cach_tach: what,
        sang: `${targetPlace} · ${target.code}${created ? " (đơn mới)" : ""}`,
        mon: text.join(", "),
        tong: sourceTotals.total,
      },
    });
    await writeAudit(tx, actor, {
      action: "order.split",
      entityType: "order",
      entityId: target.id,
      entityLabel: `Đơn ${target.code}`,
      before: created ? null : { tong: target.total },
      after: {
        cach_tach: what,
        tu: `${sourcePlace} · ${source.code}`,
        mon: text.join(", "),
        tong: targetTotals.total,
      },
    });
    return {
      version: source.version,
      targetOrderId: target.id,
      targetCode: target.code,
      targetVersion: target.version,
      created,
      ticketIds,
      discountNotice,
    };
  });
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  notify(actor.branchId, result.targetOrderId, result.targetVersion);
  notify(actor.branchId, orderId, result.version, true);
  return {
    version: result.version,
    targetOrderId: result.targetOrderId,
    targetCode: result.targetCode,
    created: result.created,
    discountNotice: result.discountNotice,
  };
}
