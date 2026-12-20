import { mulRatio } from "@/lib/money";
import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { forbidden, badRequest, ruleViolation } from "@/lib/errors";
import { type AuditActor, writeAudit } from "@/modules/audit/audit";
import { P, hasFull, type Grants } from "@/modules/auth/permissions";
import { runIdempotent } from "@/modules/system/idempotency";
import {
  lockOrder,
  insertItems,
  recalcOrder,
  notify,
  sendDraftsInTx,
  newItemSchema,
} from "@/modules/orders/orders";
import { checkOrderStock } from "@/modules/inventory/sales";
import { queueKitchenPrint } from "@/modules/orders/kitchen";
import { publish } from "@/modules/realtime/bus";
import { newId } from "@/lib/id";
import { type Span, second, serviceConfig, buffetConfig } from "./time";
import { saveSpans } from "./session";
const id = z.string().length(26);
export const serviceInput = z.object({
  id: id.optional(),
  categoryId: id,
  name: z.string().trim().min(1).max(125),
  price: z.int().min(0).max(100000000),
  active: z.boolean().default(true),
  config: serviceConfig,
});
export async function setService(
  a: AuditActor,
  d: z.infer<typeof serviceInput>,
  key: string | null,
) {
  const { branchId } = a;
  const result = await runIdempotent(key, a, "service.save", d, async (tx) => {
    const { config } = d,
      kind = config.kind;
    const groups = [
      ...new Set([
        d.categoryId,
        ...(kind === "BUFFET_TICKET" ? config.limits.map((g) => g.categoryId) : []),
      ]),
    ];
    if (
      (await tx.category.count({ where: { branchId, id: { in: groups }, deletedAt: null } })) !==
      groups.length
    )
      throw badRequest("Nhóm món không thuộc quán");
    const old = d.id
      ? await tx.product.findFirst({ where: { branchId, id: d.id, deletedAt: null } })
      : null;
    if (d.id && (!old || !(old.kind === kind || (old.kind === "COMBO" && kind === "TIMED"))))
      throw badRequest("Không thể đổi loại món");
    const values = {
      serviceConfig: config,
      name: d.name,
      categoryId: d.categoryId,
      price: d.price,
      active: d.active,
    };
    const p = old
      ? await tx.product.update({
          where: { id: old.id },
          data: old.kind === "COMBO" ? { serviceConfig: config } : values,
        })
      : await tx.product.create({
          data: {
            ...values,
            branchId,
            kind,
            unit: kind === "TIMED" ? "phiên" : "vé",
            code: (kind === "TIMED" ? "TG" : "BF") + newId().slice(-12),
          },
        });
    await writeAudit(tx, a, {
      action: "service.save",
      entityType: "product",
      entityId: p.id,
      after: d,
    });
    return { id: p.id };
  });
  publish({ branchId, type: "menu.changed" });
  return result;
}
const part = z.object({
  productId: id,
  variantId: id.optional(),
  quantity: z.int().min(1).max(500),
});
export const serviceAction = z.object({
  orderId: id,
  version: z.int().optional(),
  itemId: id.optional(),
  op: z.enum(["pause", "resume", "change", "stopAll", "round"]),
  parts: z.array(part).max(80).default([]),
  reason: z.string().trim().max(255).optional(),
  start: z.int().positive().optional(),
  end: z.int().positive().optional(),
  index: z.int().min(0).optional(),
});
export async function operate(
  a: AuditActor,
  d: z.infer<typeof serviceAction>,
  key: string | null,
  g: Grants,
  date = new Date(),
) {
  const { branchId, userId } = a,
    { op, orderId, itemId } = d,
    now = second(date);
  if (
    !userId ||
    (!hasFull(g, P.ORDER) && !(op === "stopAll" && hasFull(g, P.PAYMENT))) ||
    (op === "change" && !hasFull(g, P.PRICE_EDIT))
  )
    throw forbidden();
  if (!itemId && op !== "stopAll") throw badRequest("Thiếu dòng món");
  const res = await runIdempotent(key, a, "service." + op, d, async (tx) => {
    const order = await lockOrder(tx, branchId, orderId, d.version);
    // Đơn đã thu một phần vẫn có thể gọi thêm dịch vụ. Cần dừng giờ để thu nốt.
    if (order.paidTotal && op !== "stopAll" && op !== "pause")
      throw ruleViolation("Đơn đã thu tiền, không thể đổi phiên");
    const active = { orderId, status: { not: "CANCELLED" as const } };
    let ticketIds: string[] = [];
    if (op === "round") {
      const ticket = await tx.buffetTicket.findFirst({ where: { branchId, itemId, item: active } });
      if (!ticket || ticket.expiresAt <= date)
        throw ruleViolation("Vé buffet đã hết giờ hoặc đã hủy");
      if (!d.parts.length) throw badRequest("Chọn món cho lượt này");
      const rules = buffetConfig.parse(ticket.policy);
      const products = await tx.product.findMany({
        where: {
          branchId,
          id: { in: d.parts.map((p) => p.productId) },
          kind: "NORMAL",
          byWeight: false,
          active: true,
          deletedAt: null,
          category: { active: true, deletedAt: null },
        },
      });
      const counts = new Map<string, number>();
      for (const line of d.parts) {
        const p = products.find((p) => p.id === line.productId),
          limit = rules.limits.find((l) => l.categoryId === p?.categoryId);
        if (!p || !limit) throw ruleViolation("Món ngoài vé, hãy gọi riêng trên đơn");
        const n = (counts.get(p.categoryId) ?? 0) + line.quantity;
        if (n > limit.limit) throw ruleViolation("Vượt giới hạn nhóm trong một lượt buffet");
        counts.set(p.categoryId, n);
      }
      const ids = await insertItems(
        tx,
        a,
        orderId,
        order.businessDay,
        d.parts.map((p) => newItemSchema.parse(p)),
        { buffet: true },
      );
      if (await tx.orderItem.count({ where: { id: { in: ids }, stationId: null } }))
        throw ruleViolation("Hãy gắn khu chế biến cho món buffet");
      await tx.orderItem.updateMany({
        where: { orderId, id: { in: ids } },
        data: { parentId: ticket.itemId, unitPrice: 0, listedPrice: 0, priceListId: null },
      });
      await tx.buffetRound.create({
        data: {
          ticketId: ticket.id,
          userId,
          items: d.parts.map((p, i) => ({ ...p, itemId: ids[i] })),
        },
      });
      await checkOrderStock(tx, branchId, orderId);
      ticketIds = (await sendDraftsInTx(tx, a, order, ids)).ticketIds;
      await writeAudit(tx, a, {
        action: "buffet.round",
        entityType: "order",
        entityId: orderId,
        after: d,
      });
    } else {
      const rows = await tx.timeSession.findMany({
        where: { branchId, item: active, ...(op === "stopAll" ? { running: true } : { itemId }) },
      });
      if (!rows.length) throw ruleViolation("Không có phiên phù hợp");
      for (const r of rows) {
        const spans = structuredClone(r.spans) as unknown as Span[],
          last = spans.at(-1)!;
        if (op === "change") {
          const span = spans[d.index ?? spans.length - 1];
          if (
            !span ||
            !d.reason ||
            !d.start ||
            d.start < second(order.createdAt) - 86400 ||
            d.start < now - 31 * 86400
          )
            throw badRequest("Kiểm tra giờ bắt đầu và lý do chỉnh giờ");
          span.start = d.start;
          if (d.end != null) span.end = d.end;
        } else if (op === "resume") {
          if (r.running) throw ruleViolation("Phiên đang chạy");
          spans.push({ start: now, end: null });
        } else {
          if (!r.running) throw ruleViolation("Phiên đã dừng");
          last.end = now;
        }
        const total = await saveSpans(tx, r, spans, now);
        await writeAudit(tx, a, {
          action: "time." + op,
          entityType: "time_session",
          entityId: r.id,
          before: { spans: r.spans },
          after: { spans, total, orderId },
          reason: d.reason,
        });
      }
    }
    await recalcOrder(tx, orderId);
    return { version: order.version, ticketIds };
  });
  notify(branchId, orderId, res.version, true);
  if (res.ticketIds.length) await queueKitchenPrint(branchId, res.ticketIds);
  return res;
}
export async function serviceDesk(branchId: string, report = false) {
  const [products, groups] = await Promise.all([
    prisma.product.findMany({
      where: { branchId, deletedAt: null, kind: { in: ["TIMED", "BUFFET_TICKET", "COMBO"] } },
      select: {
        id: true,
        name: true,
        kind: true,
        price: true,
        categoryId: true,
        serviceConfig: true,
        active: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.category.findMany({
      where: { branchId, deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { products, groups, sales: report ? await salesByTicket(branchId) : null };
}

async function salesByTicket(branchId: string) {
  const tickets = await prisma.buffetTicket.findMany({
    where: { branchId, item: { order: { status: "COMPLETED" }, status: { not: "CANCELLED" } } },
    orderBy: { expiresAt: "desc" },
    take: 100,
    include: {
      item: {
        include: {
          children: { where: { status: { not: "CANCELLED" } } },
          order: {
            select: { code: true, businessDay: true, itemsTotal: true, orderDiscount: true },
          },
        },
      },
    },
  });
  const ids = tickets.map((t) => t.itemId);
  const [costs, refunds] = await Promise.all([
    prisma.stockMovement.groupBy({
      by: ["itemId"],
      where: { branchId, itemId: { in: ids }, kind: { in: ["SALE", "REFUND"] } },
      _sum: { value: true },
    }),
    prisma.refundItem.groupBy({
      by: ["orderItemId"],
      where: { orderItemId: { in: ids }, refund: { branchId } },
      _sum: { amount: true },
    }),
  ]);
  return tickets.map(({ item: i, seats }) => {
    const o = i.order;
    const sale =
      i.amount -
      (o.itemsTotal ? mulRatio(i.amount, o.orderDiscount, o.itemsTotal) : 0) -
      (refunds.find((f) => f.orderItemId === i.id)?._sum.amount ?? 0);
    const cost = costs.find((c) => c.itemId === i.id)?._sum.value;
    const portions = i.children.reduce((s, c) => s + Number(c.quantity) - Number(c.returnedQty), 0);
    return {
      id: i.id,
      code: o.code,
      day: o.businessDay,
      name: i.name,
      seats,
      portions,
      sale,
      profit: cost == null ? null : sale + Number(cost),
    };
  });
}
