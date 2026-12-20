import "server-only";
import { prisma } from "@/lib/db";
import { businessDay, businessDayRange } from "@/lib/business-day";
import { toMilli } from "@/lib/quantity";
import { getSettings } from "@/modules/settings/settings";
import { userNames } from "@/modules/reports/sales";
import { isManualSoldOut } from "@/modules/menu/sold-out";
import type { TicketContent } from "@/modules/printing/docs";
import { awayOrderName, ORDER_NAME_SELECT, type OrderNameParts } from "@/modules/orders/label";
import { onKitchenScreen, requireKitchenScreen } from "./screen";
import { readyOf } from "./progress";
import type {
  KitchenBoard,
  KitchenCancel,
  KitchenItem,
  KitchenNotice,
  KitchenProduct,
  KitchenStatus,
} from "./shared";

// Dữ liệu màn hình bếp (2.3, KE-HOACH 5.2 "Quy tắc màn hình bếp").
// Máy chủ trả hết món của quán; màn bếp tự lọc theo khu, nhóm món, bàn theo cài đặt của từng màn.

/** Báo hủy, báo chuyển bàn hiện tối đa 2 giờ (quyết định 61). */
const NOTICE_WINDOW_MS = 2 * 60 * 60_000;

export type OrderForLabel = OrderNameParts & { tables: { table: { name: string } }[] };

/** "Bàn 3", "Bàn 9 + 10", "Mang về #12", "GrabFood · GF-123"; đơn đã trả trả lại bàn thì lấy bàn ghi trên phiếu bếp. */
export function whereOf(o: OrderForLabel, ticketTables?: string | null): string {
  const names = [...new Set(o.tables.map((t) => t.table.name))];
  if (names.length) return names.join(" + ");
  if (ticketTables) return ticketTables;
  return o.type === "DINE_IN" ? o.code : awayOrderName(o);
}

export async function dayStartOf(branchId: string, now: Date) {
  const s = await getSettings(branchId);
  const day = businessDay(now, s["day.cutoff"], s["day.timezone"]);
  return businessDayRange(day, s["day.cutoff"], s["day.timezone"]).start;
}

/** Nhóm món gốc của từng nhóm (lọc theo nhóm món dùng nhóm cấp trên cùng). */
async function rootCategories(branchId: string) {
  const cats = await prisma.category.findMany({
    where: { branchId, deletedAt: null },
    select: { id: true, name: true, parentId: true, sortOrder: true },
    orderBy: { sortOrder: "asc" },
  });
  const byId = new Map(cats.map((c) => [c.id, c]));
  const rootOf = (id: string) => {
    let cur = byId.get(id);
    for (let i = 0; cur?.parentId && i < 10; i++) cur = byId.get(cur.parentId) ?? cur;
    return cur?.id ?? id;
  };
  return { cats, byId, rootOf };
}

const qty = (d: { toString(): string }) => toMilli(d) / 1000;

export async function kitchenBoard(branchId: string, now = new Date()): Promise<KitchenBoard> {
  await requireKitchenScreen(branchId);
  const dayStart = await dayStartOf(branchId, now);
  const noticeFrom = new Date(Math.max(dayStart.getTime(), now.getTime() - NOTICE_WINDOW_MS));
  const [stations, hidden, soldOutCount] = await Promise.all([
    prisma.station.findMany({
      where: { branchId, deletedAt: null },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, active: true },
    }),
    prisma.product.findMany({
      where: { branchId, kitchenHidden: true },
      select: { id: true },
    }),
    prisma.product.count({
      where: { branchId, deletedAt: null, active: true, soldOutUntil: { gt: now } },
    }),
  ]);
  const hiddenIds = hidden.map((h) => h.id);
  const notHidden = hiddenIds.length
    ? { OR: [{ productId: null }, { productId: { notIn: hiddenIds } }] }
    : {};

  const orderSelect = {
    ...ORDER_NAME_SELECT,
    id: true,
    status: true,
    guestCount: true,
    staffId: true,
    createdBy: true,
    tables: {
      where: { releasedAt: null },
      orderBy: { joinedAt: "asc" },
      select: { table: { select: { name: true } } },
    },
  } as const;

  const [candidates, cancellations, notices, speedRows] = await Promise.all([
    prisma.orderItem.findMany({
      where: {
        order: { branchId },
        stationId: { not: null },
        status: { in: ["SENT", "PREPARING", "READY"] },
        sentAt: { gte: dayStart },
        ...notHidden,
      },
      include: {
        order: { select: orderSelect },
        ticket: { select: { id: true, batch: true, lines: true } },
        modifiers: true,
        parent: { select: { name: true, quantity: true } },
      },
      orderBy: [{ sentAt: "asc" }, { sortOrder: "asc" }],
    }),
    prisma.orderItem.findMany({
      where: {
        order: { branchId },
        stationId: { not: null },
        status: "CANCELLED",
        sentAt: { not: null },
        cancelledAt: { gte: noticeFrom },
        ...notHidden,
      },
      include: {
        order: { select: orderSelect },
        ticket: { select: { lines: true } },
        parent: { select: { name: true } },
      },
      orderBy: { cancelledAt: "desc" },
      take: 50,
    }),
    prisma.kitchenTicket.findMany({
      where: { branchId, kind: "NOTICE", createdAt: { gte: noticeFrom } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.orderItem.findMany({
      where: {
        order: { branchId },
        stationId: { not: null },
        readyAt: { gte: dayStart },
        sentAt: { not: null },
      },
      select: { stationId: true, sentAt: true, readyAt: true },
    }),
  ]);

  const rows = candidates.filter((r) => onKitchenScreen(r.ticket?.lines));
  const cancelled = cancellations.filter((r) => onKitchenScreen(r.ticket?.lines));
  const products = await prisma.product.findMany({
    where: {
      id: { in: [...new Set(rows.map((r) => r.productId).filter((x): x is string => !!x))] },
    },
    select: { id: true, categoryId: true },
  });
  const { byId: catById, rootOf } = await rootCategories(branchId);
  const productCat = new Map(products.map((p) => [p.id, rootOf(p.categoryId)]));
  const names = await userNames([
    ...rows.map((r) => r.order.staffId ?? r.order.createdBy),
    ...cancelled.flatMap((c) => [c.cancelledBy, c.cancelApprovedBy]),
    ...notices.map((n) => n.createdBy),
  ]);

  const items: KitchenItem[] = rows.map((r) => {
    const quantity = toMilli(r.quantity);
    const served = toMilli(r.servedQty);
    const ready = readyOf({
      status: r.status,
      quantity,
      readyQty: toMilli(r.readyQty),
      servedQty: served,
    });
    const content = r.ticket?.lines as unknown as TicketContent | undefined;
    const dineInDone = r.order.type === "DINE_IN" && r.order.status !== "OPEN";
    const parentQty = r.parent ? qty(r.parent.quantity) : 0;
    return {
      id: r.id,
      orderId: r.orderId,
      orderCode: r.order.code,
      orderType: r.order.type,
      orderClosed: r.order.status !== "OPEN",
      where: whereOf(r.order, content?.tables),
      guests: r.order.type === "DINE_IN" ? r.order.guestCount : null,
      staff: names.get(r.order.staffId ?? r.order.createdBy ?? "") ?? null,
      stationId: r.stationId!,
      categoryId: r.productId ? (productCat.get(r.productId) ?? null) : null,
      productId: r.productId,
      name: r.name,
      unit: r.unit,
      quantity: quantity / 1000,
      readyQty: ready / 1000,
      servedQty: served / 1000,
      byWeight: r.byWeight,
      pendingWeight: r.pendingWeight,
      status: r.status as KitchenStatus,
      note: r.note,
      modifiers: r.modifiers.map((m) => (m.quantity > 1 ? `${m.name} x${m.quantity}` : m.name)),
      priority: r.priority,
      takeaway: r.takeaway,
      parent: r.parent ? `${r.parent.name}${parentQty > 1 ? ` ×${parentQty}` : ""}` : null,
      ticketId: r.ticket?.id ?? null,
      batch: r.ticket?.batch ?? 1,
      sentAt: r.sentAt!.toISOString(),
      startedAt: r.startedAt?.toISOString() ?? null,
      readyAt: r.readyAt?.toISOString() ?? null,
      remindedAt: r.remindedAt?.toISOString() ?? null,
      pending: (quantity - ready) / 1000,
      toServe: dineInDone ? 0 : Math.max(0, ready - served) / 1000,
    };
  });

  // Một lần hủy (cả combo, cả đơn) cùng một giờ hủy: gộp thành một báo hủy
  const cancelMap = new Map<string, KitchenCancel>();
  for (const c of cancelled) {
    const at = c.cancelledAt ?? now;
    const key = `${c.orderId}:${at.getTime()}`;
    let g = cancelMap.get(key);
    if (!g) {
      const content = c.ticket?.lines as unknown as TicketContent | undefined;
      g = {
        id: key,
        where: whereOf(c.order, content?.tables),
        wholeOrder: c.order.status === "CANCELLED",
        items: [],
        reason: c.cancelReason,
        by: c.cancelledBy ? (names.get(c.cancelledBy) ?? null) : null,
        approvedBy: c.cancelApprovedBy ? (names.get(c.cancelApprovedBy) ?? null) : null,
        at: at.toISOString(),
      };
      cancelMap.set(key, g);
    }
    g.items.push({
      id: c.id,
      stationId: c.stationId!,
      name: c.name,
      quantity: qty(c.quantity),
      unit: c.unit,
      byWeight: c.byWeight,
      parent: c.parent?.name ?? null,
    });
  }
  const cancels = [...cancelMap.values()];

  // Một lần chuyển, ghép, tách bàn in mỗi khu một phiếu: gộp lại thành một thông báo
  const noticeMap = new Map<string, KitchenNotice>();
  for (const n of notices) {
    const key = `${n.orderId}:${n.batch}`;
    const c = n.lines as unknown as TicketContent;
    if (!onKitchenScreen(c)) continue;
    const cur = noticeMap.get(key);
    if (cur) {
      if (n.stationId && !cur.stationIds.includes(n.stationId)) cur.stationIds.push(n.stationId);
      continue;
    }
    noticeMap.set(key, {
      id: key,
      stationIds: n.stationId ? [n.stationId] : [],
      message: c.reason ?? "Chuyển bàn",
      by: n.createdBy ? (names.get(n.createdBy) ?? c.staff ?? null) : (c.staff ?? null),
      at: n.createdAt.toISOString(),
    });
  }

  const speed = new Map<string, { seconds: number; count: number }>();
  for (const s of speedRows) {
    const cur = speed.get(s.stationId!) ?? { seconds: 0, count: 0 };
    cur.seconds += Math.max(0, (s.readyAt!.getTime() - s.sentAt!.getTime()) / 1000);
    cur.count += 1;
    speed.set(s.stationId!, cur);
  }

  const usedCats = new Set(items.map((i) => i.categoryId).filter((x): x is string => !!x));
  return {
    now: now.toISOString(),
    dayStart: dayStart.toISOString(),
    items,
    cancels,
    notices: [...noticeMap.values()],
    stations: stations.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })),
    categories: [...usedCats].map((id) => ({ id, name: catById.get(id)?.name ?? "Khác" })),
    speed: [...speed.entries()].map(([stationId, v]) => ({ stationId, ...v })),
    soldOutCount,
  };
}

/** Bảng "Báo hết món" (2.3.6): món đang bán theo khu chế biến, phần còn chờ trong phiếu đang làm. */
export async function kitchenProducts(
  branchId: string,
  now = new Date(),
): Promise<KitchenProduct[]> {
  const [products, cats, board] = await Promise.all([
    prisma.product.findMany({
      where: { branchId, deletedAt: null, active: true, kind: { in: ["NORMAL", "COMBO"] } },
      select: {
        id: true,
        name: true,
        price: true,
        byWeight: true,
        unit: true,
        stationId: true,
        categoryId: true,
        kitchenHidden: true,
        soldOutUntil: true,
        soldOutAt: true,
        soldOutBy: true,
        kind: true,
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.category.findMany({
      where: { branchId },
      select: { id: true, name: true, parentId: true, stationId: true },
    }),
    kitchenBoard(branchId, now),
  ]);
  const catById = new Map(cats.map((c) => [c.id, c]));
  const stationOf = (p: { stationId: string | null; categoryId: string; kind: string }) => {
    if (p.kind === "COMBO") return null;
    if (p.stationId) return p.stationId;
    let cur = catById.get(p.categoryId);
    for (let i = 0; cur && i < 10; i++) {
      if (cur.stationId) return cur.stationId;
      cur = cur.parentId ? catById.get(cur.parentId) : undefined;
    }
    return null;
  };
  const names = await userNames(products.map((p) => p.soldOutBy));
  return products.map((p) => {
    const mine = board.items.filter((i) => i.productId === p.id && i.pending > 0);
    const byWhere = new Map<string, number>();
    mine.forEach((i) => byWhere.set(i.where, (byWhere.get(i.where) ?? 0) + i.pending));
    const soldOut = !!p.soldOutUntil && p.soldOutUntil > now;
    return {
      id: p.id,
      name: p.name,
      price: p.price,
      byWeight: p.byWeight,
      unit: p.unit,
      stationId: stationOf(p),
      categoryName: catById.get(p.categoryId)?.name ?? "",
      hidden: p.kitchenHidden,
      soldOut,
      soldOutUntil: soldOut ? p.soldOutUntil!.toISOString() : null,
      manual: soldOut && isManualSoldOut(p.soldOutUntil),
      soldOutAt: soldOut ? (p.soldOutAt?.toISOString() ?? null) : null,
      soldOutBy: soldOut && p.soldOutBy ? (names.get(p.soldOutBy) ?? null) : null,
      pendingQty: mine.reduce((s, i) => s + (i.byWeight ? 1 : i.pending), 0),
      pendingWhere: [...byWhere.entries()]
        .map(([w, n]) => `${w} ×${String(Math.round(n * 1000) / 1000).replace(".", ",")}`)
        .join(", "),
    };
  });
}
