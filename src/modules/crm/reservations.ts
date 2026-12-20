import { bookingMessage } from "@/modules/messages/service";
import { automatic, currentDay, header } from "@/modules/inventory/ledger";
import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import type { Order } from "@/generated/prisma/client";
import { businessDay } from "@/lib/business-day";
import { badRequest, conflict, notFound, ruleViolation } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { getSettings } from "@/modules/settings/settings";
import { openInTx, openOrderSchema } from "@/modules/orders/orders";
import { publish } from "@/modules/realtime/bus";
import { requireShift } from "@/modules/shifts/lock";
import { runIdempotent } from "@/modules/system/idempotency";
import { id, money } from "./profiles";
import { voucher } from "./accounts";

const slot = {
  tableId: id.nullable(),
  startAt: z.iso.datetime(),
  duration: z.number().int().min(15).max(1440),
};
const method = z.enum(["CASH", "BANK"]);
export const bookingSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("book"),
    ...slot,
    customerId: id,
    guests: z.number().int().min(1).max(500),
    note: z.string().trim().max(255).default(""),
    deposit: money.default(0),
    method: method.default("CASH"),
    items: z
      .array(z.object({ productId: id, quantity: money.min(1).max(500) }))
      .max(100)
      .default([]),
  }),
  z.object({ action: z.literal("move"), ...slot, id }),
  z.object({ action: z.literal("deposit"), id, amount: money.min(1), method }),
  z.object({
    action: z.literal("cancel"),
    id,
    keep: money,
    reason: z.string().trim().min(1).max(255),
  }),
  z.object({
    action: z.literal("arrive"),
    id,
    tableId: id.optional(),
    chooseAgain: z.boolean().default(false),
  }),
]);
export async function checkSlot(
  tx: Tx,
  branchId: string,
  cmd: z.infer<typeof bookingSchema> & { action: "book" | "move" },
) {
  const { tableId } = cmd,
    startAt = new Date(cmd.startAt),
    endAt = new Date(+startAt + 60000 * cmd.duration);
  if (tableId) {
    await tx.$queryRaw`SELECT id FROM tables WHERE id=${tableId} AND branch_id=${branchId} FOR UPDATE`;
    if (
      !(await tx.diningTable.findFirst({
        where: { branchId, id: tableId, active: true, deletedAt: null },
      }))
    )
      throw badRequest("Bàn không còn dùng");
    if (
      await tx.reservation.findFirst({
        where: {
          branchId,
          tableId,
          id: cmd.action === "move" ? { not: cmd.id } : undefined,
          status: { in: ["BOOKED", "ARRIVED"] },
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
      })
    )
      throw conflict("Bàn đã được đặt trong khung giờ này");
  }
  return { startAt, endAt, tableId };
}
export async function book(
  actor: AuditActor,
  cmd: z.infer<typeof bookingSchema>,
  key: string | null,
) {
  const { branchId } = actor;
  const res = await runIdempotent(key, actor, "crm.booking", cmd, async (tx) => {
    if (cmd.action !== "book") {
      const bookingId = cmd.id;
      await tx.$queryRaw`SELECT id FROM reservations WHERE id=${bookingId} AND branch_id=${branchId} FOR UPDATE`;
    }
    const existing =
      cmd.action === "book"
        ? null
        : await tx.reservation.findFirst({
            where: { id: cmd.id, branchId },
            include: { customer: true, items: true, deposits: true },
          });
    if (cmd.action !== "book" && existing?.status !== "BOOKED")
      throw ruleViolation("Phiếu không còn chờ nhận bàn");
    let reservationId = existing?.id ?? "",
      orderId: string | null = null;
    if (cmd.action === "book") {
      const customer = await tx.customer.findFirst({
        where: { branchId, id: cmd.customerId, deletedAt: null },
      });
      if (!customer) throw notFound("Không có khách này");
      const slot = await checkSlot(tx, branchId, cmd);
      const products = await tx.product.findMany({
        where: {
          branchId,
          deletedAt: null,
          active: true,
          id: { in: cmd.items.map((i) => i.productId) },
        },
      });
      const items = cmd.items.map((i) => {
        const product = products.find((p) => p.id === i.productId);
        if (!product) throw badRequest("Món đặt trước không còn bán");
        return { ...i, name: product.name, branchId };
      });
      reservationId = (
        await tx.reservation.create({
          data: {
            branchId,
            customerId: customer.id,
            guests: cmd.guests,
            note: cmd.note,
            ...slot,
            createdBy: actor.userId!,
            items: { create: items },
          },
        })
      ).id;
    }
    if (cmd.action === "move")
      await tx.reservation.update({
        where: { id: cmd.id },
        data: await checkSlot(tx, branchId, cmd),
      });
    const record = async (kind: string, amount: number, method: string, shiftId: string) => {
      const v =
        method === "CASH" && kind !== "KEEP"
          ? await voucher(
              tx,
              actor,
              shiftId,
              amount > 0 ? "Cọc đặt bàn" : "Hoàn cọc",
              amount,
              reservationId,
            )
          : null;
      const deposit = await tx.reservationDeposit.create({
        data: {
          branchId,
          reservationId,
          kind,
          method,
          amount,
          createdBy: actor.userId!,
          shiftId,
          voucherId: v?.id,
        },
      });
      if (method === "BANK" && kind !== "KEEP")
        await automatic(
          tx,
          header(actor, await currentDay(branchId)),
          method,
          amount,
          "DEPOSIT",
          deposit.id,
          amount > 0 ? "Cọc đặt bàn" : "Hoàn cọc",
        );
    };
    if (cmd.action === "deposit" || (cmd.action === "book" && cmd.deposit)) {
      if (existing?.deposits.some((d) => d.method !== cmd.method))
        throw badRequest("Dùng cùng hình thức với khoản cọc đầu tiên");
      const shift = await requireShift(tx, branchId);
      await record(
        "RECEIVE",
        cmd.action === "deposit" ? cmd.amount : cmd.deposit,
        cmd.method,
        shift.id,
      );
    }
    if (existing && cmd.action === "cancel") {
      const total = existing.deposits.reduce((s, d) => s + d.amount, 0);
      if (cmd.keep > total) throw ruleViolation("Giữ quá số cọc");
      if (total) {
        const shift = await requireShift(tx, branchId),
          method = existing.deposits[0].method;
        if (cmd.keep < total) await record("RETURN", cmd.keep - total, method, shift.id);
        if (cmd.keep) await record("KEEP", cmd.keep, method, shift.id);
      }
      await tx.reservation.update({ where: { id: cmd.id }, data: { status: "CANCELLED" } });
    }
    if (existing && cmd.action === "arrive") {
      if (!existing.tableId && cmd.tableId) {
        const slot = await checkSlot(tx, branchId, {
          action: "move",
          id: existing.id,
          tableId: cmd.tableId,
          startAt: existing.startAt.toISOString(),
          duration: (+existing.endAt - +existing.startAt) / 60000,
        });
        await tx.reservation.update({ where: { id: existing.id }, data: slot });
        existing.tableId = cmd.tableId;
      }
      if (!existing.tableId) throw badRequest("Xếp bàn trước khi nhận khách");
      if (cmd.tableId && cmd.tableId !== existing.tableId)
        throw conflict("Bàn đã thay đổi. Tải lại phiếu đặt.");
      const settings = await getSettings(branchId),
        day = businessDay(new Date(), settings["day.cutoff"], settings["day.timezone"]);
      const o = await openInTx(
        tx,
        actor,
        openOrderSchema.parse({
          tableIds: [existing.tableId],
          guestCount: existing.guests,
          note: cmd.chooseAgain
            ? [
                existing.note,
                "Chọn lại món đặt trước: " +
                  existing.items.map((i) => i.quantity + " × " + i.name).join(", "),
              ]
                .filter(Boolean)
                .join(" · ")
                .slice(0, 500)
            : existing.note,
        }),
        day,
        cmd.chooseAgain ? { customerId: existing.customerId, items: [] } : existing,
      );
      orderId = o.id;
      await tx.reservation.update({ where: { id: cmd.id }, data: { orderId, status: "ARRIVED" } });
    }
    if (cmd.action === "book" || cmd.action === "cancel" || cmd.action === "arrive")
      await bookingMessage(
        tx,
        branchId,
        reservationId,
        cmd.action === "book" ? "BOOK" : cmd.action === "arrive" ? "ARRIVE" : "CANCEL_BOOK",
      );
    await writeAudit(tx, actor, {
      action: "reservation." + cmd.action,
      entityType: "reservation",
      entityId: reservationId,
      after: cmd,
      reason: cmd.action === "cancel" ? cmd.reason : null,
    });
    return { id: reservationId, orderId };
  });
  publish({ type: "tables.changed", branchId, data: { orderId: res.orderId } });
  return res;
}
export async function settleReservation(tx: Tx, actor: AuditActor, o: Order, shiftId: string) {
  const b = await tx.reservation.findUnique({
    where: { orderId: o.id },
    include: { deposits: true, customer: true },
  });
  if (!b) return;
  const total = b.deposits.reduce((s, d) => s + d.amount, 0);
  const applied =
    (
      await tx.payment.aggregate({
        where: { orderId: o.id, kind: "DEPOSIT", voidedAt: null },
        _sum: { amount: true },
      })
    )._sum.amount ?? 0;
  if (applied !== Math.min(total, o.total))
    throw ruleViolation("Tiền cọc không khớp với đơn. Vui lòng tải lại đơn.");
  const extra = total - applied;
  if (extra > 0) {
    const method = b.deposits[0].method;
    const v =
      method === "CASH"
        ? await voucher(tx, actor, shiftId, "Hoàn cọc thừa", -extra, b.customer.name)
        : null;
    const deposit = await tx.reservationDeposit.create({
      data: {
        branchId: o.branchId,
        reservationId: b.id,
        shiftId,
        amount: -extra,
        method,
        kind: "RETURN",
        createdBy: actor.userId!,
        voucherId: v?.id,
      },
    });
    if (method === "BANK")
      await automatic(
        tx,
        header(actor, await currentDay(o.branchId)),
        method,
        -extra,
        "DEPOSIT",
        deposit.id,
        "Hoàn cọc thừa",
      );
  }
  await tx.reservation.update({ where: { id: b.id }, data: { status: "DONE" } });
}
export async function schedule(branchId: string) {
  const where = { branchId, deletedAt: null, active: true };
  const [bookings, tables, products] = await Promise.all([
    prisma.reservation.findMany({
      where: { branchId, status: "BOOKED" },
      orderBy: { startAt: "asc" },
      include: {
        customer: { select: { name: true, phone: true } },
        table: { select: { name: true } },
        items: true,
        deposits: true,
      },
    }),
    prisma.diningTable.findMany({
      where,
      select: { id: true, name: true, seats: true },
      orderBy: [{ area: { sortOrder: "asc" } }, { areaId: "asc" }, { sortOrder: "asc" }],
    }),
    prisma.product.findMany({ where, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return {
    tables,
    products,
    bookings: bookings.map((b) => ({
      id: b.id,
      tableId: b.tableId,
      table: b.table?.name ?? "",
      customer: b.customer,
      guests: b.guests,
      startAt: b.startAt.toISOString(),
      endAt: b.endAt.toISOString(),
      duration: (+b.endAt - +b.startAt) / 60000,
      note: b.note,
      items: b.items.map((i) => ({ name: i.name, quantity: i.quantity })),
      deposit: b.deposits.reduce((s, r) => s + r.amount, 0),
      method: b.deposits[0]?.method,
    })),
  };
}
