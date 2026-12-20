import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma, transaction, type Tx } from "@/lib/db";
import { notFound, ruleViolation } from "@/lib/errors";
import { milliToDecimalString, toMilli } from "@/lib/quantity";
import type { AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import { dayStartOf, whereOf } from "@/modules/kitchen/board";
import { manualServiceIds } from "@/modules/kitchen/screen";
import { flowStatus, readyOf } from "@/modules/kitchen/progress";
import { qtyText } from "@/modules/kitchen/shared";
import { ORDER_NAME_SELECT } from "@/modules/orders/label";
import { NOTICE_LIMIT, type NoticeStatus, type NoticeView, type ReadyNoticeData } from "./shared";

// Thông báo từ bếp trên thu ngân (2.5.2; KE-HOACH 5.2 "Quy tắc thông báo từ bếp trên thu ngân",
// quyết định 65–69). Lưu ở máy chủ để máy mở sau, mất mạng rồi có lại vẫn thấy; trạng thái của
// thông báo món xong tính lại mỗi lần đọc từ món trên đơn, nên không phải sửa thông báo cũ.

const TABLES = {
  where: { releasedAt: null },
  select: { table: { select: { name: true } } },
} as const;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Báo các máy thu ngân: có thông báo mới. */
export function publishNotices(branchId: string, ids: string[]) {
  if (ids.length) publish({ type: "notice.created", branchId, data: { ids } });
}

/** Một món bếp vừa báo xong trong một lần bấm. Số lượng tính theo số nghìn. */
export interface ReadyChange {
  id: string;
  orderId: string;
  stationId: string | null;
  name: string;
  unit: string;
  byWeight: boolean;
  added: number;
  readyTo: number;
}

/**
 * Bếp báo xong (quyết định 66): mỗi đơn một thông báo cho mỗi lần bấm. Đơn tại bàn đã thanh toán thì
 * không báo, vì khách đã dùng xong và bếp chỉ bấm cho gọn màn. Gọi trong giao dịch của thao tác bếp.
 */
export async function createReadyNotices(
  tx: Tx,
  actor: AuditActor,
  changes: ReadyChange[],
  source: "kitchen" | "direct" = "kitchen",
): Promise<string[]> {
  if (!changes.length) return [];
  const orderIds = [...new Set(changes.map((c) => c.orderId))];
  const stationIds = [...new Set(changes.flatMap((c) => (c.stationId ? [c.stationId] : [])))];
  const orders = await tx.order.findMany({
    where: { id: { in: orderIds }, branchId: actor.branchId },
    select: { ...ORDER_NAME_SELECT, id: true, status: true, tables: TABLES },
  });
  const stations = stationIds.length
    ? await tx.station.findMany({
        where: { id: { in: stationIds } },
        select: { id: true, name: true },
      })
    : [];
  const stationName = new Map(stations.map((s) => [s.id, s.name]));
  const ids: string[] = [];
  for (const o of orders) {
    if (o.type === "DINE_IN" && o.status !== "OPEN") continue;
    const mine = changes.filter((c) => c.orderId === o.id);
    const where = whereOf(o);
    const label = (c: ReadyChange) =>
      `${qtyText({ quantity: c.added / 1000, byWeight: c.byWeight, unit: c.unit })} ${c.name}`;
    const names = mine.map(label);
    const state = source === "direct" ? "" : " đã xong";
    const short = `${where} · ${names.join(", ")}${state}`;
    const title =
      names.length <= 2 && short.length <= 200 ? short : `${where} · ${names.length} món${state}`;
    const fromStations = [
      ...new Set(mine.flatMap((c) => (c.stationId ? [stationName.get(c.stationId) ?? ""] : []))),
    ].filter(Boolean);
    const by = fromStations.length ? fromStations.join(", ") : "Bếp";
    const origin = source === "direct" ? "Lấy trực tiếp" : `${by} báo xong`;
    const body = title === short ? origin : `${origin}: ${names.join(", ")}`;
    const data: ReadyNoticeData = {
      where,
      stations: fromStations,
      items: mine.map((c) => ({
        id: c.id,
        name: c.name,
        unit: c.unit,
        byWeight: c.byWeight,
        quantity: c.added / 1000,
        readyTo: c.readyTo,
      })),
    };
    const n = await tx.notification.create({
      data: {
        branchId: actor.branchId,
        kind: "KITCHEN_READY",
        orderId: o.id,
        title: clip(title, 200),
        body: clip(body, 500),
        data: data as unknown as Prisma.InputJsonValue,
        createdBy: actor.userId,
      },
    });
    ids.push(n.id);
  }
  return ids;
}

/**
 * Báo hết món, mở bán lại thủ công (quyết định 68): báo mọi máy thu ngân, kèm phần còn chờ bếp làm ở
 * bàn nào và cách tự mở lại. Gọi trong giao dịch của thao tác hết món.
 */
export async function createSoldOutNotice(
  tx: Tx,
  actor: AuditActor,
  product: { id: string; name: string },
  soldOut: boolean,
  mode: "day" | "manual",
  now = new Date(),
): Promise<string> {
  const who = actor.userName ?? "Quán";
  let title: string;
  let body: string;
  if (soldOut) {
    const dayStart = await dayStartOf(actor.branchId, now);
    const items = await tx.orderItem.findMany({
      where: {
        productId: product.id,
        status: { in: ["SENT", "PREPARING", "READY"] },
        sentAt: { gte: dayStart },
        order: { branchId: actor.branchId },
      },
      select: {
        id: true,
        parentId: true,
        kitchenTicketId: true,
        status: true,
        quantity: true,
        readyQty: true,
        servedQty: true,
        byWeight: true,
        order: {
          select: { ...ORDER_NAME_SELECT, tables: TABLES },
        },
      },
    });
    const manual = await manualServiceIds(tx, actor.branchId, items);
    const byWhere = new Map<string, number>();
    for (const it of items) {
      if (manual.has(it.id)) continue;
      const quantity = toMilli(it.quantity);
      const ready = readyOf({
        status: it.status,
        quantity,
        readyQty: toMilli(it.readyQty),
        servedQty: toMilli(it.servedQty),
      });
      if (ready >= quantity) continue;
      const left = it.byWeight ? 1000 : quantity - ready;
      const where = whereOf(it.order);
      byWhere.set(where, (byWhere.get(where) ?? 0) + left);
    }
    const total = [...byWhere.values()].reduce((s, n) => s + n, 0);
    const pending = total
      ? ` Còn ${qtyText({ quantity: total / 1000, byWeight: false, unit: "" })} phần chờ bếp làm: ${[
          ...byWhere.entries(),
        ]
          .map(([w, n]) => `${w} ×${qtyText({ quantity: n / 1000, byWeight: false, unit: "" })}`)
          .join(", ")}; bếp không đủ làm thì đổi món cho khách.`
      : "";
    title = `${who} báo hết ${product.name}`;
    body =
      `Đã khóa gọi thêm trên mọi máy.${pending}` +
      (mode === "manual" ? " Giữ tới khi mở bán lại." : " Tự mở lại đầu ngày bán hàng mới.");
  } else {
    title = `${who} mở bán lại ${product.name}`;
    body = "Gọi món lại được ngay trên mọi máy.";
  }
  const n = await tx.notification.create({
    data: {
      branchId: actor.branchId,
      kind: soldOut ? "SOLD_OUT" : "BACK_ON_SALE",
      productId: product.id,
      title: clip(title, 200),
      body: clip(body, 500),
      createdBy: actor.userId,
      createdAt: now,
    },
  });
  return n.id;
}

const ITEM_SELECT = {
  id: true,
  orderId: true,
  splitFromId: true,
  status: true,
  quantity: true,
  readyQty: true,
  servedQty: true,
  returnedQty: true,
  createdAt: true,
  order: {
    select: { ...ORDER_NAME_SELECT, id: true, status: true, tables: TABLES },
  },
} as const;

type ItemRow = Prisma.OrderItemGetPayload<{ select: typeof ITEM_SELECT }>;

/** Món trong thông báo và phần tách ra từ món đó (tách bàn, tách hóa đơn). */
function loadItems(db: Tx | typeof prisma, ids: string[]): Promise<ItemRow[]> {
  if (!ids.length) return Promise.resolve([]);
  return db.orderItem.findMany({
    where: { OR: [{ id: { in: ids } }, { splitFromId: { in: ids } }] },
    select: ITEM_SELECT,
    orderBy: { id: "asc" },
  });
}

interface Part {
  row: ItemRow;
  quantity: number;
  ready: number;
  served: number;
  /** Còn mang ra được: đơn tại bàn phải đang mở, đơn mang về đã trả trước vẫn được */
  live: boolean;
}

/** Các phần của một món tính theo lúc báo: dòng gốc và phần tách ra sau đó, bỏ phần đã hủy. */
function partsOf(rows: ItemRow[], itemId: string, at: Date) {
  const active = rows.filter(
    (r) =>
      r.status !== "CANCELLED" &&
      (r.id === itemId || (r.splitFromId === itemId && r.createdAt >= at)),
  );
  const parts: Part[] = active
    .filter((row) => toMilli(row.returnedQty) < toMilli(row.quantity))
    .map((row) => {
      const quantity = toMilli(row.quantity);
      const served = toMilli(row.servedQty);
      const ready = readyOf({
        status: row.status,
        quantity,
        readyQty: toMilli(row.readyQty),
        servedQty: served,
      });
      return {
        row,
        quantity,
        ready,
        served,
        live: row.order.type !== "DINE_IN" || row.order.status === "OPEN",
      };
    });
  return { parts, returned: active.length > 0 && !parts.length };
}

const sum = (parts: Part[], key: "quantity" | "ready" | "served") =>
  parts.reduce((s, p) => s + p[key], 0);

/** Trạng thái thông báo món xong và chỗ ngồi hiện tại, theo món trên đơn lúc đọc (quyết định 67). */
function readyState(data: ReadyNoticeData, rows: ItemRow[], at: Date) {
  const waiting: Part[] = [];
  const states = data.items.map((n): NoticeStatus => {
    const { parts, returned } = partsOf(rows, n.id, at);
    if (returned) return "returned";
    if (!parts.length) return "cancelled";
    // Hủy bớt phần sau khi bếp báo thì chỉ còn tính tới số còn lại
    const target = Math.min(n.readyTo, sum(parts, "quantity"));
    if (sum(parts, "served") >= target) return "served";
    if (n.undone || sum(parts, "ready") < target) return "undone";
    const left = parts.filter((p) => p.live && p.ready > p.served);
    if (!left.length) return "closed";
    waiting.push(...left);
    return "waiting";
  });
  const status: NoticeStatus =
    (["waiting", "undone", "closed", "served", "returned"] as const).find((s) =>
      states.includes(s),
    ) ?? "cancelled";
  const orders = [...new Map(waiting.map((p) => [p.row.order.id, p.row.order])).values()];
  return { status, orders, places: [...new Set(orders.map((o) => whereOf(o)))] };
}

/** Thông báo trong ngày bán hàng, mới nhất trước, tối đa 50 (quyết định 65). */
export async function listNotices(branchId: string, now = new Date()): Promise<NoticeView[]> {
  const dayStart = await dayStartOf(branchId, now);
  const rows = await prisma.notification.findMany({
    where: { branchId, createdAt: { gte: dayStart } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: NOTICE_LIMIT,
  });
  const dataOf = (r: (typeof rows)[number]) =>
    r.kind === "KITCHEN_READY" && r.data ? (r.data as unknown as ReadyNoticeData) : null;
  const itemIds = [...new Set(rows.flatMap((r) => dataOf(r)?.items.map((i) => i.id) ?? []))];
  const orderIds = [...new Set(rows.flatMap((r) => (r.orderId ? [r.orderId] : [])))];
  const productIds = [...new Set(rows.flatMap((r) => (r.productId ? [r.productId] : [])))];
  const [items, orders, products] = await Promise.all([
    loadItems(prisma, itemIds),
    prisma.order.findMany({
      where: { id: { in: orderIds } },
      select: { id: true, status: true },
    }),
    prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, soldOutUntil: true },
    }),
  ]);
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const soldOut = new Set(
    products.filter((p) => p.soldOutUntil && p.soldOutUntil > now).map((p) => p.id),
  );
  return rows.map((r) => {
    const view: NoticeView = {
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      at: r.createdAt.toISOString(),
      orderId: r.orderId,
      orderOpen: !!r.orderId && orderById.get(r.orderId)?.status === "OPEN",
      movedTo: null,
      status: "info",
    };
    const data = dataOf(r);
    if (data) {
      const s = readyState(data, items, r.createdAt);
      view.status = s.status;
      const place = s.places.join(", ");
      if (place && place !== data.where) view.movedTo = place;
      const target = s.orders.find((o) => o.status === "OPEN") ?? s.orders[0];
      if (target) {
        view.orderId = target.id;
        view.orderOpen = target.status === "OPEN";
      }
    } else if (r.kind === "SOLD_OUT") {
      // Hết, mở lại rồi hết lần nữa: chỉ thông báo mới nhất còn "Đang hết"
      view.status = r.productId && soldOut.delete(r.productId) ? "soldout" : "reopened";
    }
    return view;
  });
}

/**
 * Bếp sửa bấm nhầm "xong": ghi vào các thông báo trong ngày của món đó, để lần báo xong sau không làm
 * thông báo cũ hiện lại "Chờ mang ra" (quyết định 67). Phần đã mang ra vẫn tính là đã mang ra.
 */
export async function markNoticesUndone(
  tx: Tx,
  branchId: string,
  itemIds: string[],
  now = new Date(),
) {
  if (!itemIds.length) return;
  const hit = new Set(itemIds);
  const rows = await tx.notification.findMany({
    where: { branchId, kind: "KITCHEN_READY", createdAt: { gte: await dayStartOf(branchId, now) } },
    select: { id: true, data: true },
  });
  for (const r of rows) {
    const data = r.data as unknown as ReadyNoticeData | null;
    if (!data?.items.some((i) => hit.has(i.id) && !i.undone)) continue;
    const next: ReadyNoticeData = {
      ...data,
      items: data.items.map((i) => (hit.has(i.id) ? { ...i, undone: true } : i)),
    };
    await tx.notification.update({
      where: { id: r.id },
      data: { data: next as unknown as Prisma.InputJsonValue },
    });
  }
}

/**
 * "Đã mang ra" ngay trên thông báo (quyết định 67): mang ra đúng phần bếp đã báo xong trong thông báo
 * này. Giống bếp, thao tác không đổi tiền nên không khóa đơn, không đổi phiên bản đơn, làm được cả với
 * đơn mang về đã trả trước.
 */
export async function serveFromNotice(actor: AuditActor, noticeId: string) {
  const n = await prisma.notification.findFirst({
    where: { id: noticeId, branchId: actor.branchId, kind: "KITCHEN_READY" },
  });
  const itemIds = (n?.data as unknown as ReadyNoticeData | null)?.items.map((i) => i.id) ?? [];
  if (!n || !itemIds.length) throw notFound("Không tìm thấy thông báo");
  const orderIds = await transaction(async (tx) => {
    // Khóa trước rồi mới đọc: hai máy cùng bấm, hoặc bếp vừa sửa bấm nhầm, thì tính trên số mới nhất
    const list = Prisma.join(itemIds);
    await tx.$queryRaw`SELECT id FROM order_items WHERE id IN (${list}) OR split_from_id IN (${list}) FOR UPDATE`;
    const fresh = await tx.notification.findUniqueOrThrow({ where: { id: n.id } });
    const data = fresh.data as unknown as ReadyNoticeData;
    const rows = await loadItems(tx, itemIds);
    const touched = new Set<string>();
    for (const item of data.items) {
      if (item.undone) continue;
      const { parts } = partsOf(rows, item.id, fresh.createdAt);
      let left = Math.min(item.readyTo, sum(parts, "quantity")) - sum(parts, "served");
      for (const p of parts) {
        const take = Math.min(left, p.ready - p.served);
        if (take <= 0 || !p.live) continue;
        await tx.orderItem.update({
          where: { id: p.row.id },
          data: {
            servedQty: milliToDecimalString(p.served + take),
            // Giữ số bếp đã xong: món đang "Đã ra món" một phần vẫn hiện đúng phần còn chờ mang ra
            readyQty: milliToDecimalString(p.ready),
            status: flowStatus(p.row.status, p.quantity, p.ready, p.served + take),
          },
        });
        touched.add(p.row.orderId);
        left -= take;
      }
    }
    return [...touched];
  });
  if (!orderIds.length)
    throw ruleViolation("Món đã được mang ra hoặc bếp vừa đổi trạng thái. Danh sách đã tải lại.");
  publish({ type: "kitchen.items", branchId: actor.branchId, data: { orderIds } });
  return { served: true };
}
