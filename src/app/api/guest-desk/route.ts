import { desk } from "@/modules/guest/desk";
import { z } from "zod";
import { badRequest, forbidden } from "@/lib/errors";
import { P, hasFull } from "@/modules/auth/permissions";
import { api, readJson } from "@/server/api";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { configure, policySchema } from "@/modules/guest/catalog";
import { decide, resolveRequest } from "@/modules/guest/requests";
import { confirmBooking } from "@/modules/guest/forms";
import { applyCredit, closeCredit, linkCredit } from "@/modules/guest/credit";

const id = z.string().length(26);
const schema = z.discriminatedUnion("op", [
  decide.extend({ op: z.literal("decide") }),
  z.object({ op: z.literal("settings"), d: policySchema }),
  z.object({
    op: z.literal("credit"),
    id,
    orderId: id,
    // Số tiền người xử lý đã thấy trên màn hình; bắt buộc khi khoản về thiếu hoặc thừa
    collect: z.number().int().positive().optional(),
  }),
  z.object({ op: z.literal("creditLink"), id }),
  z.object({
    op: z.literal("creditClose"),
    id,
    reason: z.string().trim().min(3, "Ghi lý do đóng khoản này").max(255),
  }),
  z.object({ op: z.literal("booking"), id, tableId: id.nullable() }),
]);
const access = { anyOf: [P.ORDER, P.PAYMENT, P.SYSTEM, P.CUSTOMER] };
export const POST = api(access, async ({ req, user, actor }) => {
  const d = await readJson(req, schema),
    g = user.grants;
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã thao tác");
  if (d.op === "settings" && hasFull(g, P.SYSTEM)) {
    if ((d.d.autoSend && !hasFull(g, P.ORDER)) || (d.d.autoPay && !hasFull(g, P.PAYMENT)))
      throw forbidden();
    return configure(actor, d.d, key);
  }
  if (d.op === "decide" && hasFull(g, P.ORDER)) return resolveRequest(actor, d);
  if (d.op === "credit" && hasFull(g, P.PAYMENT))
    return applyCredit(actor, d.id, d.orderId, false, d.collect);
  if (d.op === "creditLink" && hasFull(g, P.PAYMENT)) return linkCredit(actor, d.id);
  if (d.op === "creditClose" && hasFull(g, P.PAYMENT)) return closeCredit(actor, d.id, d.reason);
  if (d.op === "booking" && (hasFull(g, P.PAYMENT) || hasFull(g, P.CUSTOMER)))
    return confirmBooking(actor, d.id, d.tableId);
  throw forbidden();
});
export const GET = api(access, async ({ user }) => desk(user.branchId, user.grants));
