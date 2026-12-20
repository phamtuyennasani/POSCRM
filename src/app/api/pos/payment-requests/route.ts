import { api, readJson } from "@/server/api";
import { P, hasFull } from "@/modules/auth/permissions";
import { badRequest, forbidden } from "@/lib/errors";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { requestCommand, updatePaymentRequest } from "@/modules/payments/requests";

export const POST = api({ permission: P.ORDER }, async ({ actor, user, req }) => {
  const cmd = await readJson(req, requestCommand);
  if (cmd.action === "accept" ? !hasFull(user.grants, P.PAYMENT) : user.roleCode !== "WAITER")
    throw forbidden();
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã thao tác.");
  return updatePaymentRequest(actor, cmd, key);
});
