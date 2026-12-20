import "server-only";
import { manualServiceIds } from "./screen";
import type { OrderItem } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { toMilli } from "@/lib/quantity";
import type { AuditActor } from "@/modules/audit/audit";
import { createReadyNotices, type ReadyChange } from "@/modules/notifications/notifications";

type Line = Pick<OrderItem, "id" | "productId" | "stationId" | "pendingWeight">;

/** Chỉ xét cấu hình chung của quán. Bộ lọc riêng từng màn bếp không thay đổi cách ra món.
 * Dòng cha combo cũng không có khu, nhưng tiến độ nằm ở từng món con. */
export async function directItems<T extends Line>(db: Tx, branchId: string, rows: T[]) {
  const candidates = rows.filter((i) => !i.pendingWeight);
  const ids = [...new Set(candidates.flatMap((i) => (i.productId ? [i.productId] : [])))];
  const products = ids.length
    ? await db.product.findMany({
        where: { branchId, id: { in: ids }, kind: "NORMAL" },
        select: { id: true, kitchenHidden: true },
      })
    : [];
  const hidden = new Map(products.map((p) => [p.id, p.kitchenHidden]));
  return candidates.filter((i) => {
    if (!i.productId) return !i.stationId;
    const hide = hidden.get(i.productId);
    return hide !== undefined && (hide || !i.stationId);
  });
}

/** Đơn đang mở từ phiên bản trước vẫn có thể còn nước ẩn ở SENT. Hiển thị đúng ngay
 * khi tải lại mà không ghi đè lịch sử, tiền hoặc số phần đã giao. */
export async function serviceLines<
  T extends Line & Pick<OrderItem, "status" | "parentId" | "kitchenTicketId">,
>(db: Tx, branchId: string, rows: T[], open: boolean) {
  const [pickup, manual] = await Promise.all([
    open ? directItems(db, branchId, rows) : [],
    manualServiceIds(db, branchId, rows),
  ]);
  const direct = new Set(pickup.map((i) => i.id));
  return rows.map((i) => {
    const directServe = direct.has(i.id);
    const waiting = directServe && (i.status === "SENT" || i.status === "PREPARING");
    return {
      ...i,
      directServe,
      manualServe: !directServe && manual.has(i.id),
      status: waiting ? ("READY" as const) : i.status,
    };
  });
}

/** Các dòng đã khóa trong giao dịch gửi món, nhập cân hoặc ẩn món. Giữ nguyên số đã giao.
 * Chỉ bếp thực sự làm mới có startedAt/readyAt và được tính vào tốc độ chế biến. */
export async function readyForPickup(tx: Tx, actor: AuditActor, rows: OrderItem[]) {
  if (!rows.length) return;
  const changes: ReadyChange[] = [];
  const groups = new Map<string, string[]>();
  for (const i of rows) {
    const qty = i.quantity.toString();
    const group = groups.get(qty) ?? [];
    group.push(i.id);
    groups.set(qty, group);
    const readyTo = toMilli(i.quantity);
    const added = readyTo - Math.max(toMilli(i.readyQty), toMilli(i.servedQty));
    if (added > 0)
      changes.push({
        id: i.id,
        orderId: i.orderId,
        stationId: null,
        name: i.name,
        unit: i.unit,
        byWeight: i.byWeight,
        added,
        readyTo,
      });
  }
  for (const [qty, ids] of groups) {
    await tx.orderItem.updateMany({
      where: { id: { in: ids }, status: { in: ["SENT", "PREPARING"] }, pendingWeight: false },
      data: { status: "READY", readyQty: qty },
    });
  }
  // Máy thu ngân tải chuông sau sự kiện order.updated hoặc kitchen.items khi giao dịch đã chốt.
  await createReadyNotices(tx, actor, changes, "direct");
}
