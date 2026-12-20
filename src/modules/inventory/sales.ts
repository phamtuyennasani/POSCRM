import "server-only";
import { transaction, type Tx } from "@/lib/db";
import { mulRatio } from "@/lib/money";
import { toMilli } from "@/lib/quantity";
import { ruleViolation } from "@/lib/errors";
import type { AuditActor } from "@/modules/audit/audit";
import { enqueue } from "@/modules/queue/queue";
import {
  checkPeriod,
  currentDay,
  header,
  lockBooks,
  material,
  move,
  scale,
  type Header,
} from "./ledger";

type Need = { ingredientId: string; itemId: string; qty: number; sold: number };
type Ticket = { id: string; code: string };
// Món con đã nhân số lượng combo. Chỉ điều chỉnh tỷ lệ khi kiểm đồ hoặc hủy.
async function requirements(
  tx: Tx,
  branchId: string,
  orderId: string,
  only?: { id: string; qty: number }[],
  preparedOnly = false,
) {
  const items = await tx.orderItem.findMany({
    where: { orderId, order: { branchId }, status: { notIn: ["CANCELLED", "PENDING_CONFIRM"] } },
    include: { modifiers: true, buffetTicket: true },
  });
  const targets = items
    .flatMap((i) => [i.productId, i.variantId, ...i.modifiers.map((m) => m.modifierId)])
    .filter((id): id is string => !!id);
  const recipes = await tx.recipe.findMany({ where: { branchId, targetId: { in: targets } } });
  const byTarget = new Map<string, typeof recipes>();
  for (const r of recipes) {
    const k = r.target + r.targetId;
    byTarget.set(k, [...(byTarget.get(k) ?? []), r]);
  }
  const needs: Need[] = [];
  for (const root of items.filter((i) => !i.parentId)) {
    const all = toMilli(root.quantity);
    const selected = only?.find((s) => s.id === root.id);
    if (only && !selected) continue;
    const sold = selected?.qty ?? all - toMilli(root.returnedQty);
    if (!sold || !all) continue;
    const sum = new Map<string, number>();
    for (const item of items.filter((i) => i.id === root.id || i.parentId === root.id)) {
      if (item.id === root.id && root.buffetTicket) continue;
      if (
        preparedOnly &&
        !(root.buffetTicket ? [item] : [root, item]).some(
          (i) =>
            // Nước chờ lấy chưa hề qua bếp. Dòng READY cũ chưa có readyQty vẫn là món đã làm.
            i.status === "PREPARING" ||
            i.status === "SERVED" ||
            (i.status === "READY" && Number(i.readyQty) === 0) ||
            i.startedAt ||
            i.readyAt ||
            Number(i.servedQty) > 0,
        )
      )
        continue;
      const n = item.id === root.id ? sold : mulRatio(toMilli(item.quantity), sold, all);
      function addRecipe(rows: typeof recipes | undefined, qty: number) {
        for (const r of rows ?? [])
          sum.set(r.ingredientId, (sum.get(r.ingredientId) ?? 0) + scale(Number(r.qtyMilli), qty));
      }
      addRecipe(
        byTarget.get("VARIANT" + item.variantId) ?? byTarget.get("PRODUCT" + item.productId),
        n,
      );
      for (const m of item.modifiers)
        addRecipe(byTarget.get("MODIFIER" + m.modifierId), n * m.quantity);
    }
    for (const [ingredientId, qty] of sum)
      if (qty) needs.push({ ingredientId, itemId: root.id, qty, sold });
  }
  return needs;
}

async function availability(tx: Tx, branchId: string, needs: Need[], allowNegative: boolean) {
  if (!needs.length) return;
  const used = new Map<string, number>();
  for (const n of needs) used.set(n.ingredientId, (used.get(n.ingredientId) ?? 0) + n.qty);
  const ids = [...used.keys()];
  const pending = await tx.stockEvent.findMany({
    where: { branchId, postedAt: null },
    select: { payload: true },
  });
  for (const e of pending)
    for (const n of e.payload as unknown as Need[])
      if (used.has(n.ingredientId)) used.set(n.ingredientId, used.get(n.ingredientId)! + n.qty);
  const balances = await tx.stockMovement.groupBy({
    by: ["ingredientId"],
    where: { branchId, ingredientId: { in: ids } },
    _sum: { qtyMilli: true },
  });
  const missing = ids.filter(
    (id) => Number(balances.find((b) => b.ingredientId === id)?._sum.qtyMilli ?? 0) < used.get(id)!,
  );
  if (!missing.length) return;
  const names = await tx.ingredient.findMany({
    where: { branchId, id: { in: missing } },
    select: { name: true },
  });
  const message = "Không đủ tồn kho cho đơn này · " + names.map((n) => n.name).join(", ");
  if (!allowNegative) throw ruleViolation(message);
  return message;
}
export async function checkOrderStock(tx: Tx, branchId: string, orderId: string) {
  const policy = await tx.stockPolicy.findUnique({ where: { branchId } });
  if (!policy?.enabled) return;
  return availability(
    tx,
    branchId,
    await requirements(tx, branchId, orderId),
    policy.allowNegative,
  );
}
export async function queueSale(tx: Tx, a: AuditActor, order: Ticket) {
  const policy = await lockBooks(tx, a.branchId);
  if (!policy?.enabled) return;
  const h = header(a, await currentDay(a.branchId));
  await checkPeriod(tx, h);
  const needs = await requirements(tx, a.branchId, order.id);
  if (!needs.length) return;
  if (!policy.allowNegative) await availability(tx, a.branchId, needs, false);
  await tx.stockEvent.create({
    data: { ...h, orderId: order.id, orderCode: order.code, payload: needs },
  });
  await enqueue(
    {
      branchId: a.branchId,
      type: "stock.sale",
      payload: { orderId: order.id },
      label: "Xuất kho " + order.code,
      dedupeKey: "stock.sale:" + order.id,
    },
    tx,
  );
}

// Chốt các đơn đang chờ trước khi thay đổi giá vốn, kiểm kho, hoàn hàng hoặc khóa kỳ.
export async function flushSales(tx: Tx, branchId: string, take?: number) {
  const pending = await tx.stockEvent.findMany({
    where: { branchId, postedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take,
  });
  for (const e of pending) {
    const h = { branchId, createdBy: e.createdBy, businessDay: e.businessDay };
    await checkPeriod(tx, h);
    for (const n of e.payload as unknown as Need[]) {
      await move(tx, h, await material(tx, branchId, n.ingredientId), -n.qty, {
        kind: "SALE",
        sourceId: e.orderId,
        sourceCode: e.orderCode,
        itemId: n.itemId,
      });
    }
    await tx.stockEvent.update({ where: { id: e.id }, data: { postedAt: new Date() } });
  }
}

export async function postSales(branchId: string, take?: number) {
  await transaction(
    async (tx) => {
      await lockBooks(tx, branchId);
      await flushSales(tx, branchId, take);
    },
    { timeout: 60000 },
  );
}

export async function wasteForOrder(
  tx: Tx,
  a: AuditActor,
  order: Ticket,
  kind: "CANCEL" | "CHECK",
  note: string,
  only?: { id: string; qty: number }[],
  returnId?: string,
) {
  const policy = await lockBooks(tx, a.branchId);
  if (!policy?.enabled) return;
  const h = header(a, await currentDay(a.branchId));
  const rows = await requirements(tx, a.branchId, order.id, only, kind === "CANCEL");
  if (!rows.length) return;
  await checkPeriod(tx, h);
  await flushSales(tx, a.branchId);
  for (const n of rows)
    await move(tx, h, await material(tx, a.branchId, n.ingredientId), -n.qty, {
      kind,
      sourceId: returnId ?? order.id,
      sourceCode: order.code,
      itemId: n.itemId,
      note: note.slice(0, 255),
    });
}

export async function refundStock(
  tx: Tx,
  h: Header,
  orderId: string,
  refundId: string,
  code: string,
  lines: { id: string | null; quantity: number }[],
) {
  const event = await tx.stockEvent.findFirst({ where: { branchId: h.branchId, orderId } });
  if (!event) return;
  await lockBooks(tx, h.branchId);
  await checkPeriod(tx, h);
  await flushSales(tx, h.branchId);
  const prev = await tx.refundItem.findMany({
    where: { refund: { orderId, branchId: h.branchId, restock: true, id: { not: refundId } } },
  });
  const original = await tx.stockMovement.findMany({
    where: { branchId: h.branchId, kind: "SALE", sourceId: orderId },
  });
  for (const n of event.payload as unknown as Need[]) {
    const line = lines.find((l) => l.id === n.itemId);
    if (!line) continue;
    const b = prev
      .filter((l) => l.orderItemId === n.itemId)
      .reduce((s, r) => s + toMilli(r.quantity), 0);
    const part = (v: number) => mulRatio(v, b + line.quantity, n.sold) - mulRatio(v, b, n.sold);
    const row = original.find((o) => o.itemId === n.itemId && o.ingredientId === n.ingredientId)!;
    await move(
      tx,
      h,
      await material(tx, h.branchId, n.ingredientId),
      part(n.qty),
      { kind: "REFUND", sourceId: refundId, sourceCode: code, itemId: n.itemId },
      part(-Number(row.value)),
    );
  }
}
