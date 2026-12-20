import { depositRelations, depositSummary } from "@/modules/payments/deposit";
import type { Timer, Span } from "@/modules/extensions/time";
import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, forbidden, ruleViolation } from "@/lib/errors";
import { hashToken } from "@/modules/auth/session";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { currentDay } from "@/modules/inventory/ledger";
import { checkOrderStock } from "@/modules/inventory/sales";
import {
  openInTx,
  openOrderSchema,
  insertItems,
  lockOrder,
  newItemSchema,
  recalcOrder,
  sendDraftsInTx,
  notify,
} from "@/modules/orders/orders";
import { queueKitchenPrint } from "@/modules/orders/kitchen";
import { serviceLines } from "@/modules/kitchen/direct";
import { publish } from "@/modules/realtime/bus";
import { geo, verify, near, menuData, tableContext } from "./catalog";
import { transferQr } from "@/modules/payments/payments";
import { limit } from "@/modules/access/zone";
import type { QrOrderRequest } from "@/generated/prisma/client";

export const secret = z.string().regex(/^[\w-]{32,96}$/);
const id = z.string().length(26);
const input = z.object({
  productId: id,
  variantId: id.nullable().optional(),
  quantity: z.int().min(1).max(50),
  options: z.array(id).max(30).default([]),
  note: z.string().trim().max(180).default(""),
});
export const submit = z.object({
  code: z.string().max(150),
  token: secret,
  kind: z.enum(["ORDER", "CALL", "BILL"]),
  lines: z.array(input).max(30).default([]),
  prepaid: z.boolean().default(false),
  location: geo.optional(),
});
export type GuestLine = z.infer<typeof input> & {
  name: string;
  price: number;
  weight: boolean;
  reason?: string;
  itemId?: string;
};
export const decide = z.object({
  id,
  reasons: z.array(z.string().trim().max(160).min(1).nullable()).max(30),
});
export async function expire(branchId: string) {
  await prisma.qrOrderRequest.updateMany({
    where: { branchId, status: "PENDING", expiresAt: { lte: new Date() } },
    data: { status: "EXPIRED" },
  });
}
export async function submitRequest(d: z.infer<typeof submit>) {
  const tokenHash = hashToken(d.token);
  const result = await transaction(async (tx) => {
    const { p, id } = await verify(tx, d.code);
    const { branchId } = p;
    near(p, d.location);
    await tx.$queryRaw`SELECT id FROM tables WHERE id=${id} FOR UPDATE`;
    const previous = await tx.qrOrderRequest.findUnique({ where: { tokenHash } });
    if (previous) {
      if (previous.tableId !== id) throw forbidden();
      return { branchId, id: previous.id, auto: false };
    }
    if (
      !limit("guest.table." + id, 10, 3600000) ||
      (await tx.qrOrderRequest.count({
        where: { tableId: id, createdAt: { gt: new Date(Date.now() - 3600000) } },
      })) >= 10
    )
      throw ruleViolation("Bàn đã đạt giới hạn 10 yêu cầu mỗi giờ, vui lòng gọi nhân viên");
    const { table, orderId } = await tableContext(tx, p, id);
    if ((d.kind === "ORDER") !== !!d.lines.length) throw badRequest("Kiểm tra lại giỏ món");
    const menu = d.kind === "ORDER" ? await menuData(tx, p, id) : null;
    const lines: GuestLine[] = d.lines.map((l) => {
      const v = menu?.items.find((v) => v.id === l.productId);
      if (!v) throw ruleViolation("Món đã hết hoặc không còn trên thực đơn");
      const size = v.variants.find((i) => i.id === l.variantId);
      if (!size && (v.variants.length || l.variantId)) throw badRequest("Chọn lại cỡ món");
      const mods = v.groups.flatMap((g) => {
        const options = g.options.filter((o) => l.options.includes(o.id));
        if (options.length < g.min || (g.max && options.length > g.max))
          throw badRequest("Chọn lại " + g.name);
        return options;
      });
      if (mods.length !== l.options.length) throw badRequest("Kiểm tra lại topping");
      return {
        ...l,
        name: [v.name, size?.name, ...mods.map((m) => m.name)].filter(Boolean).join(" · "),
        price: (size?.price ?? v.price) + mods.reduce((s, m) => s + m.price, 0),
        weight: v.weight,
      };
    });
    const request = await tx.qrOrderRequest.create({
      data: {
        branchId,
        tableId: id,
        tableName: table.name,
        orderId,
        tokenHash,
        kind: d.kind,
        lines,
        prepaid: d.prepaid,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 900000),
      },
    });
    return { branchId, id: request.id, auto: p.autoSend && d.kind === "ORDER" };
  });
  if (result.auto) {
    try {
      await resolveRequest(
        { branchId: result.branchId, userId: null, userName: "Khách QR" },
        { id: result.id, reasons: d.lines.map(() => null) },
        true,
      );
    } catch {
      /* Cần thu ngân xử lý khi bàn, giá hoặc tồn thay đổi trong lúc gửi. */
    }
  }
  publish({ type: "tables.changed", branchId: result.branchId, data: { orderId: null } });
  return requestStatus(d.token);
}
async function accept(tx: Tx, a: AuditActor, r: QrOrderRequest, lines: GuestLine[]) {
  const { branchId } = a;
  const p = await tx.guestPolicy.findUniqueOrThrow({ where: { branchId } });
  await tx.$queryRaw`SELECT id FROM tables WHERE id=${r.tableId} FOR UPDATE`;
  const { orderId: active } = await tableContext(tx, p, r.tableId);
  // Khi khách quét lúc bàn trống, yêu cầu chỉ có thể thuộc lượt đầu sau lúc quét.
  if (
    r.orderId
      ? r.orderId !== active
      : await tx.orderTable.findFirst({
          where: { tableId: r.tableId, releasedAt: { gte: r.createdAt } },
          select: { id: true },
        })
  )
    return null;
  const orderId =
    active ??
    (
      await openInTx(
        tx,
        a,
        openOrderSchema.parse({ tableIds: [r.tableId] }),
        await currentDay(branchId),
      )
    ).id;
  const order = await lockOrder(tx, branchId, orderId, null);
  const kept = lines.filter((l) => !l.reason);
  if (kept.some((l) => (p.hidden as string[]).includes(l.productId)))
    throw ruleViolation("Món đã ẩn khỏi thực đơn QR");
  const drafts = kept.map((l) =>
    newItemSchema.parse({
      productId: l.productId,
      variantId: l.variantId,
      quantity: l.quantity,
      modifiers: l.options.map((modifierId) => ({ modifierId })),
      note: l.note,
    }),
  );
  const ids = await insertItems(tx, a, orderId, order.businessDay, drafts, { qr: true });
  const items = await tx.orderItem.findMany({ where: { orderId, id: { in: ids } } });
  kept.forEach((l, i) => {
    const item = items.find((row) => row.id === ids[i]);
    if (!item || item.unitPrice + item.modifierTotal !== l.price)
      throw ruleViolation("Giá đã đổi, yêu cầu khách xác nhận lại");
    l.itemId = item.id;
  });
  await recalcOrder(tx, orderId);
  await checkOrderStock(tx, branchId, orderId);
  const { ticketIds } = await sendDraftsInTx(tx, a, order, ids);
  return { orderId, version: order.version, ticketIds };
}
export async function resolveRequest(a: AuditActor, d: z.infer<typeof decide>, automatic = false) {
  const { branchId } = a;
  const result = await transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM qr_order_requests WHERE id=${d.id} AND branch_id=${branchId} FOR UPDATE`;
    const row = await tx.qrOrderRequest.findFirst({ where: { id: d.id, branchId } });
    if (!row) throw badRequest("Không có lượt gọi này");
    if (row.status !== "PENDING") return { status: row.status, sent: null };
    if (row.expiresAt <= new Date()) {
      await tx.qrOrderRequest.update({ where: { id: row.id }, data: { status: "EXPIRED" } });
      return { status: "EXPIRED", sent: null };
    }
    if (
      automatic &&
      !(await tx.guestPolicy.count({ where: { branchId, autoSend: true, enabled: true } }))
    )
      return { status: row.status, sent: null };
    const lines = row.lines as unknown as GuestLine[];
    if (lines.length !== d.reasons.length) throw badRequest("Phải xác nhận từng dòng món");
    lines.forEach((l, i) => {
      if (d.reasons[i]) l.reason = d.reasons[i]!;
    });
    const kept = lines.some((l) => !l.reason);
    const sent = kept ? await accept(tx, a, row, lines) : null;
    const status =
      row.kind !== "ORDER" ? "HANDLED" : !kept ? "REJECTED" : sent ? "ACCEPTED" : "EXPIRED";
    await tx.qrOrderRequest.update({
      where: { id: row.id },
      data: { status, orderId: sent?.orderId ?? row.orderId, resolvedBy: a.userId, lines },
    });
    await writeAudit(tx, a, {
      action: "qr.resolve",
      entityId: row.id,
      entityType: "qr",
      after: { status, reasons: d.reasons, automatic },
    });
    return { status, sent };
  });
  if (result.sent) {
    await queueKitchenPrint(branchId, result.sent.ticketIds);
    notify(branchId, result.sent.orderId, result.sent.version, true);
  } else publish({ type: "tables.changed", branchId, data: { orderId: null } });
  return { status: result.status };
}
export async function requestStatus(token: string) {
  const r = await prisma.qrOrderRequest.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!r || Date.now() - r.createdAt.getTime() > 24 * 3600000)
    throw forbidden("Lượt gọi không còn hiệu lực");
  const status = r.status === "PENDING" && r.expiresAt <= new Date() ? "EXPIRED" : r.status;
  if (status !== r.status) await expire(r.branchId);
  const lines = r.lines as unknown as GuestLine[];
  const order =
    r.orderId && status === "ACCEPTED"
      ? await prisma.order.findFirst({
          where: { id: r.orderId, branchId: r.branchId },
          select: {
            code: true,
            total: true,
            paidTotal: true,
            status: true,
            ...depositRelations,
            items: {
              where: { status: { not: "CANCELLED" } },
              select: {
                id: true,
                status: true,
                stationId: true,
                kitchenTicketId: true,
                parentId: true,
                productId: true,
                quantity: true,
                returnedQty: true,
                pendingWeight: true,
                name: true,
                timeSession: { select: { spans: true, policy: true, running: true } },
              },
            },
          },
        })
      : null;
  const service = order
    ? await serviceLines(prisma, r.branchId, order.items, order.status === "OPEN")
    : [];
  const statusById = new Map(
    service.map((i) => {
      const manual = i.manualServe && (i.status === "SENT" || i.status === "PREPARING");
      const status = manual ? "ACCEPTED" : i.status;
      return [i.id, Number(i.returnedQty) >= Number(i.quantity) ? "RETURNED" : status] as const;
    }),
  );
  const pending = order?.items.some(
    (i) =>
      i.timeSession?.running ||
      i.pendingWeight ||
      i.status === "DRAFT" ||
      i.status === "PENDING_CONFIRM",
  );
  const due = order ? depositSummary(order).due : 0;
  const qr =
    r.prepaid && order?.status === "OPEN" && !pending && due > 0
      ? await transferQr(r.branchId, due, order.code)
      : null;
  const paymentNote =
    r.prepaid && order?.status === "OPEN" && !qr
      ? pending
        ? "Còn món chờ chốt, cân hoặc tính giờ. Vui lòng chờ nhân viên xác nhận."
        : !due
          ? "Không còn tiền phải thu sau khi trừ cọc."
          : "Bàn chưa có mã chuyển khoản. Vui lòng thanh toán với nhân viên."
      : null;
  return {
    status,
    kind: r.kind,
    table: r.tableName,
    expiresAt: r.expiresAt.toISOString(),
    paid: order?.status === "COMPLETED",
    timers:
      order?.status === "OPEN"
        ? order.items.flatMap((i) =>
            i.timeSession
              ? [
                  {
                    id: i.id,
                    name: i.name,
                    policy: i.timeSession.policy as unknown as Timer,
                    spans: i.timeSession.spans as unknown as Span[],
                    running: i.timeSession.running,
                  },
                ]
              : [],
          )
        : [],
    paymentNote,
    qr: qr ? { data: qr.data, content: qr.content, amount: qr.amount } : null,
    lines: lines.map((l) => ({
      name: l.name,
      note: l.note,
      quantity: l.quantity,
      price: l.price,
      weight: l.weight,
      reason: l.reason,
      status: l.itemId && order ? (statusById.get(l.itemId) ?? "CANCELLED") : undefined,
    })),
  };
}
export async function pendingRequests(branchId: string, history = false) {
  const rows = await prisma.qrOrderRequest.findMany({
    where: { branchId, ...(history ? {} : { status: "PENDING", expiresAt: { gt: new Date() } }) },
    orderBy: { createdAt: "desc" },
    take: history ? 60 : 200,
  });
  return rows.map((r) => ({
    id: r.id,
    tableName: r.tableName,
    tableId: r.tableId,
    orderId: r.orderId,
    kind: r.kind,
    created: r.createdAt.toISOString(),
    status: r.status === "PENDING" && r.expiresAt <= new Date() ? "EXPIRED" : r.status,
    lines: r.lines as unknown as GuestLine[],
  }));
}
