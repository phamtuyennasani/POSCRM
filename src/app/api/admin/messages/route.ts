import { api, readJson } from "@/server/api";
import { P, hasFull } from "@/modules/auth/permissions";
import { badRequest, forbidden } from "@/lib/errors";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { messageInput } from "@/modules/messages/shared";
import { messaging, gatewayReady } from "@/modules/messages/service";
export const POST = api({ permission: P.SYSTEM }, async ({ req, user, actor }) => {
  if (!hasFull(user.grants, P.CUSTOMER) || !hasFull(user.grants, P.REPORT)) throw forbidden();
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã thao tác");
  const d = await readJson(req, messageInput);
  if (d.op === "template" && d.enabled && !gatewayReady())
    throw badRequest("Chưa cấu hình cổng gửi tin");
  return messaging(actor, d, key);
});
