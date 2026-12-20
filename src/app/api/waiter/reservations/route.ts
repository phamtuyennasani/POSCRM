import { z } from "zod";
import { api, readJson } from "@/server/api";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { book } from "@/modules/crm/reservations";
import { badRequest, forbidden } from "@/lib/errors";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
const id = z.string().length(26);
const arrival = z.strictObject({ id, tableId: id, chooseAgain: z.boolean().default(false) });
export const GET = api({ permission: P.ORDER }, async ({ user, actor }) => {
  if (user.roleCode !== "WAITER") throw forbidden();
  const rows = await prisma.reservation.findMany({
    where: { branchId: actor.branchId, status: "BOOKED" },
    orderBy: { startAt: "asc" },
    select: {
      id: true,
      tableId: true,
      startAt: true,
      endAt: true,
      customer: { select: { name: true } },
      table: { select: { name: true } },
      guests: true,
      note: true,
      items: { select: { name: true, quantity: true } },
      deposits: { select: { amount: true } },
    },
  });
  return {
    bookings: rows.map(({ customer, table, deposits, ...b }) => ({
      ...b,
      customer: customer.name,
      table: table?.name ?? "",
      deposit: deposits.reduce((s, d) => s + d.amount, 0),
    })),
  };
});
export const POST = api({ permission: P.ORDER }, async ({ user, actor, req }) => {
  if (user.roleCode !== "WAITER") throw forbidden();
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã thao tác.");
  return book(actor, { action: "arrive", ...(await readJson(req, arrival)) }, key);
});
