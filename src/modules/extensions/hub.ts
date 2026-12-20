import "server-only";
import { prisma, transaction, type Tx } from "@/lib/db";
import { businessDay, businessDayRange } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { currentDay } from "@/modules/inventory/ledger";
import { addDays } from "@/modules/reports/shared";
import { z } from "zod";
import { range } from "@/modules/inventory/reports";
import { badRequest } from "@/lib/errors";

const hubSchema = z.object({ enabled: z.boolean(), hold: z.boolean() });
export const hubKey = (branchId: string) => ({ branchId, name: "localHub" });
export async function hubStatus(db: Tx, branchId: string) {
  const row = await db.extensionSetting.findUnique({ where: { branchId_name: hubKey(branchId) } });
  return row ? hubSchema.parse(row.value) : { enabled: false, hold: false };
}
// Gói không chứa tên khách, điện thoại, địa chỉ hoặc thông tin định danh của người thanh toán.
const packet = z.object({
  day: z.iso.date(),
  kind: z.enum(["ORDER", "PAYMENT", "REFUND", "STOCK", "CASH"]),
  id: z.string().length(26),
  amount: z.int(),
  code: z.string().optional(),
  status: z.string().optional(),
  orderId: z.string().optional(),
  unit: z.string().optional(),
  qty: z.int().optional(),
});
type Packet = z.infer<typeof packet>;
export async function capture(tx: Tx, branchId: string, from: string, to: string) {
  range({ from, to });
  const where = { branchId, businessDay: { gte: from, lte: to } };
  const settings = await getSettings(branchId);
  const cutoff = settings["day.cutoff"],
    timezone = settings["day.timezone"];
  const completedAt = {
    gte: businessDayRange(from, cutoff, timezone).start,
    lt: businessDayRange(to, cutoff, timezone).end,
  };
  const [orders, payments, refunds, stock, cash] = await Promise.all([
    tx.order.findMany({
      // Cập nhật cả gói đã gửi theo ngày mở khi đơn được thu đủ ở kỳ khác.
      where: { branchId, OR: [{ businessDay: where.businessDay }, { completedAt }] },
      select: {
        id: true,
        code: true,
        businessDay: true,
        total: true,
        status: true,
        completedAt: true,
      },
    }),
    tx.payment.findMany({
      where,
      select: {
        id: true,
        businessDay: true,
        amount: true,
        kind: true,
        orderId: true,
        voidedAt: true,
      },
    }),
    tx.refund.findMany({
      where,
      select: { id: true, businessDay: true, amount: true, orderId: true },
    }),
    tx.stockMovement.findMany({
      where,
      select: {
        id: true,
        businessDay: true,
        ingredientId: true,
        qtyMilli: true,
        value: true,
        kind: true,
      },
    }),
    tx.cashEntry.findMany({
      where,
      select: { id: true, businessDay: true, accountId: true, amount: true, source: true },
    }),
  ]);
  const events: Packet[] = [
    ...orders.map((r) => ({
      kind: "ORDER" as const,
      id: r.id,
      code: r.code,
      day: r.completedAt ? businessDay(r.completedAt, cutoff, timezone) : r.businessDay,
      status: r.status,
      amount: r.total,
    })),
    ...payments.map((r) => ({
      kind: "PAYMENT" as const,
      id: r.id,
      orderId: r.orderId,
      day: r.businessDay,
      status: r.voidedAt ? "VOID" : r.kind,
      amount: r.amount,
    })),
    ...refunds.map((r) => ({
      kind: "REFUND" as const,
      id: r.id,
      orderId: r.orderId,
      day: r.businessDay,
      amount: r.amount,
    })),
    ...stock.map((r) => ({
      kind: "STOCK" as const,
      id: r.id,
      unit: r.ingredientId,
      status: r.kind,
      day: r.businessDay,
      amount: Number(r.value),
      qty: Number(r.qtyMilli),
    })),
    ...cash.map((r) => ({
      kind: "CASH" as const,
      id: r.id,
      unit: r.accountId,
      status: r.source,
      day: r.businessDay,
      amount: r.amount,
    })),
  ];
  for (let offset = 0; offset < events.length; offset += 300) {
    const batch = events.slice(offset, offset + 300).map((payload) => ({
      branchId,
      ref: payload.kind + "/" + payload.id,
      payload: packet.parse(payload),
    }));
    const existing = await tx.syncLog.findMany({
      where: { branchId, ref: { in: batch.map((r) => r.ref) } },
    });
    const prior = new Map(existing.map((r) => [r.ref, r]));
    const newRows = batch.filter((r) => !prior.has(r.ref));
    if (newRows.length) await tx.syncLog.createMany({ data: newRows, skipDuplicates: true });
    for (const row of batch) {
      const old = prior.get(row.ref);
      if (old && JSON.stringify(packet.parse(old.payload)) !== JSON.stringify(row.payload))
        await tx.syncLog.update({
          where: { id: old.id },
          data: { payload: row.payload, sentAt: null },
        });
    }
  }
  return events.length;
}
export async function receiveLocal(branchId: string) {
  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId} FOR UPDATE`;
    const config = await hubStatus(tx, branchId);
    if (!config.enabled || config.hold) return 0;
    const waiting = await tx.syncLog.findMany({
      where: { branchId, sentAt: null },
      take: 200,
      orderBy: { createdAt: "asc" },
    });
    for (const row of waiting) {
      const payload = packet.parse(row.payload);
      if (row.ref !== payload.kind + "/" + payload.id) throw badRequest("Gói sai mã nguồn");
      const key = { branchId, ref: row.ref },
        data = { kind: payload.kind, day: payload.day, payload };
      await tx.hubRecord.upsert({
        where: { branchId_ref: key },
        create: { ...key, ...data },
        update: data,
      });
    }
    if (waiting.length)
      await tx.syncLog.updateMany({
        where: { branchId, id: { in: waiting.map((r) => r.id) } },
        data: { sentAt: new Date() },
      });
    return waiting.length;
  });
}
export async function syncLocal(branchId: string, from?: string, to?: string) {
  if (!(await hubStatus(prisma, branchId)).enabled) return 0;
  const end = to ?? (await currentDay(branchId));
  await transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId} FOR UPDATE`;
      await capture(tx, branchId, from ?? addDays(end, -1), end);
    },
    { timeout: 60000 },
  );
  return receiveLocal(branchId);
}
export async function centralTotals(branchIds: string[], day: string) {
  const rows = await prisma.hubRecord.findMany({ where: { branchId: { in: branchIds }, day } });
  return branchIds.map((branchId) => {
    const packets = rows.filter((r) => r.branchId === branchId).map((r) => packet.parse(r.payload));
    const sales = packets.filter((p) => p.kind === "ORDER" && p.status === "COMPLETED");
    const sum = (kind: Packet["kind"]) =>
      packets
        .filter((p) => p.kind === kind && p.status !== "VOID")
        .reduce((s, r) => s + r.amount, 0);
    return {
      branchId,
      orders: sales.length,
      net: sales.reduce((s, r) => s + r.amount, 0) - sum("REFUND"),
      payments: sum("PAYMENT"),
      cash: sum("CASH"),
      stock: sum("STOCK"),
    };
  });
}
