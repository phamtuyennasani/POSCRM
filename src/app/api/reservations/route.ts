import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { schedule, bookingSchema, book } from "@/modules/crm/reservations";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { badRequest, forbidden } from "@/lib/errors";
const access = { anyOf: [P.PAYMENT, P.CUSTOMER] };
export const GET = api(access, async ({ actor }) => schedule(actor.branchId));
export const POST = api(access, async ({ req, actor, user }) => {
  const cmd = await readJson(req, bookingSchema);
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã giao dịch");
  if (
    (cmd.action === "arrive" && !user.grants[P.ORDER]) ||
    (!user.grants[P.PAYMENT] &&
      (cmd.action === "deposit" ||
        cmd.action === "cancel" ||
        (cmd.action === "book" && cmd.deposit)))
  )
    throw forbidden();
  return book(actor, cmd, key);
});
