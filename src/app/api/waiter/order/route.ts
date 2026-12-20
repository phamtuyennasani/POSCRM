import { api, readJson, approvalFromHeaders } from "@/server/api";
import { approversFor, verifyApprover } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { editWaiterOrder, waiterEdit } from "@/modules/orders/orders";
import { badRequest, forbidden } from "@/lib/errors";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
export const GET = api({ permission: P.ORDER }, async ({ user, actor }) => {
  if (user.roleCode !== "WAITER") throw forbidden();
  return { approvers: await approversFor(actor.branchId, P.VOID_DISCOUNT) };
});
export const POST = api({ permission: P.ORDER }, async ({ user, actor, req, meta }) => {
  if (user.roleCode !== "WAITER") throw forbidden();
  const cmd = await readJson(req, waiterEdit);
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã thao tác.");
  const approval = approvalFromHeaders(req);
  const approver =
    cmd.action === "replace" && approval
      ? await verifyApprover(actor.branchId, P.VOID_DISCOUNT, approval, meta)
      : null;
  return editWaiterOrder(actor, cmd, key, approver);
});
