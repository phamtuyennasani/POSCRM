import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { transaction } from "@/lib/db";
import { notFound, ruleViolation } from "@/lib/errors";
import { milliToDecimalString, toMilli } from "@/lib/quantity";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import {
  createReadyNotices,
  markNoticesUndone,
  publishNotices,
  type ReadyChange,
} from "@/modules/notifications/notifications";
import { onKitchenScreen, requireKitchenScreen } from "./screen";
import { flowStatus, readyOf } from "./progress";
import { dayStartOf } from "./board";
import { directItems, readyForPickup } from "./direct";
import { kitchenActionSchema, type KitchenActionInput } from "./shared";

// Thao tác trên màn hình bếp (2.3.3, 2.3.7, 2.3.8; quyết định 58, 59, 63).
// Đổi trạng thái món không đổi tiền: không khóa đơn, không tăng phiên bản đơn (thu ngân không bị báo
// "vừa sửa ở máy khác"), làm được cả với đơn đã trả (mang về trả trước). Không ghi nhật ký.

const WORKING = ["SENT", "PREPARING", "READY"];

export interface KitchenActionResult {
  updated: number;
  /** Món theo cân chưa nhập cân nên chưa báo xong (quyết định 59) */
  skipped: string[];
}

export async function kitchenAction(
  actor: AuditActor,
  raw: KitchenActionInput,
): Promise<KitchenActionResult> {
  const input = kitchenActionSchema.parse(raw);
  const ids = [...new Set(input.itemIds)];
  const now = new Date();
  const result = await transaction(async (tx) => {
    // Khóa các dòng: hai màn bếp cùng bấm "Xong 1 suất" thì màn sau tính trên số mới
    await tx.$queryRaw`SELECT id FROM order_items WHERE id IN (${Prisma.join(ids)}) FOR UPDATE`;
    await requireKitchenScreen(actor.branchId, tx);
    const rows = await tx.orderItem.findMany({
      where: { id: { in: ids }, order: { branchId: actor.branchId } },
      include: { ticket: { select: { lines: true } } },
    });
    const items = rows.filter((item) => onKitchenScreen(item.ticket?.lines));
    if (items.length === 0) throw notFound("Không tìm thấy món");
    // Màn bếp có thể chưa kịp nhận sự kiện ẩn món, nhất là lúc bấm hoàn tác.
    const direct = new Set((await directItems(tx, actor.branchId, items)).map((i) => i.id));
    let updated = 0;
    const skipped: string[] = [];
    const orderIds = new Set<string>();
    const readyChanges: ReadyChange[] = [];
    const undone: string[] = [];
    for (const it of items) {
      if (!WORKING.includes(it.status) || direct.has(it.id)) continue;
      const quantity = toMilli(it.quantity);
      const served = toMilli(it.servedQty);
      const ready = readyOf({
        status: it.status,
        quantity,
        readyQty: toMilli(it.readyQty),
        servedQty: served,
      });
      let data: Prisma.OrderItemUpdateInput | null = null;
      switch (input.action) {
        case "start":
          if (it.status === "SENT") data = { status: "PREPARING", startedAt: now };
          break;
        case "wait":
          if (it.status === "PREPARING" && ready === 0) data = { status: "SENT", startedAt: null };
          break;
        case "ready": {
          if (ready >= quantity) break;
          if (it.pendingWeight) {
            skipped.push(it.name);
            break;
          }
          const add =
            input.quantity !== undefined && !it.byWeight ? input.quantity * 1000 : quantity;
          const next = Math.min(quantity, ready + add);
          data = {
            readyQty: milliToDecimalString(next),
            status: flowStatus(it.status, quantity, next, served),
            startedAt: it.startedAt ?? now,
            readyAt: now,
          };
          readyChanges.push({
            id: it.id,
            orderId: it.orderId,
            stationId: it.stationId,
            name: it.name,
            unit: it.unit,
            byWeight: it.byWeight,
            added: next - ready,
            readyTo: next,
          });
          break;
        }
        case "undo":
          // Bấm nhầm "xong": trả về đang làm, phần đã mang ra giữ nguyên
          if (ready > served) {
            undone.push(it.id);
            data = {
              readyQty: milliToDecimalString(served),
              status: "PREPARING",
              readyAt: null,
              startedAt: it.startedAt ?? now,
            };
          }
          break;
        case "serve":
          if (ready > served)
            data = {
              servedQty: milliToDecimalString(ready),
              status: flowStatus(it.status, quantity, ready, ready),
            };
          break;
      }
      if (!data) continue;
      await tx.orderItem.update({ where: { id: it.id }, data });
      orderIds.add(it.orderId);
      updated += 1;
    }
    // Báo thu ngân món xong (2.5.2, quyết định 66), cùng giao dịch với thao tác bếp
    const notices = await createReadyNotices(tx, actor, readyChanges);
    await markNoticesUndone(tx, actor.branchId, undone, now);
    return { updated, skipped, orderIds: [...orderIds], notices };
  });
  if (result.updated === 0 && result.skipped.length === 0)
    throw ruleViolation("Món đã đổi trạng thái ở máy khác. Màn bếp sẽ tải lại.");
  if (result.orderIds.length) publishKitchen(actor.branchId, result.orderIds);
  publishNotices(actor.branchId, result.notices);
  return { updated: result.updated, skipped: result.skipped };
}

/** Báo màn bếp và thu ngân: món của các đơn này vừa đổi trạng thái. */
export function publishKitchen(branchId: string, orderIds: string[]) {
  publish({ type: "kitchen.items", branchId, data: { orderIds } });
}

/** Ẩn, hiện món trên màn bếp (2.3.8, quyết định 63): áp dụng mọi màn, ghi nhật ký. */
export async function setKitchenHidden(
  actor: AuditActor,
  productId: string,
  hidden: boolean,
  approvedBy: { id: string; name: string } | null,
) {
  const { branchId } = actor;
  const dayStart = hidden ? await dayStartOf(branchId, new Date()) : null;
  const orderIds = await transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} AND branch_id = ${branchId} FOR UPDATE`;
    await requireKitchenScreen(branchId, tx);
    const p = await tx.product.findFirst({ where: { id: productId, branchId, deletedAt: null } });
    if (!p) throw notFound("Không tìm thấy món");
    if (p.kitchenHidden === hidden) return null;
    await tx.product.update({ where: { id: productId }, data: { kitchenHidden: hidden } });
    const affected = new Set<string>();
    if (dayStart && p.kind === "NORMAL") {
      // Chỉ lấy đơn đang phục vụ. Đơn mang về trả trước vẫn cần giao trong ngày.
      const ids = await tx.$queryRaw<{ id: string }[]>`
        SELECT i.id FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE o.branch_id = ${branchId} AND i.product_id = ${productId}
          AND i.status IN ('SENT','PREPARING') AND i.pending_weight = 0
          AND (o.status = 'OPEN' OR (o.status = 'COMPLETED' AND o.type <> 'DINE_IN' AND i.sent_at >= ${dayStart}))
        FOR UPDATE`;
      if (ids.length) {
        const rows = await tx.orderItem.findMany({ where: { id: { in: ids.map((i) => i.id) } } });
        await readyForPickup(tx, actor, rows);
        for (const row of rows) affected.add(row.orderId);
      }
    }
    await writeAudit(tx, actor, {
      action: hidden ? "product.kitchen_hide" : "product.kitchen_show",
      entityType: "product",
      entityId: productId,
      entityLabel: `Món ${p.name}`,
      approvedBy,
    });
    return [...affected];
  });
  if (orderIds) publish({ type: "kitchen.items", branchId, data: { orderIds, productId } });
  return { hidden };
}
