import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { sendToKitchen } from "@/modules/orders/orders";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionOnly } from "@/server/orders-api";

// Gửi bếp (1A.4.13): mỗi khu chế biến có món một phiếu
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const input = await readJson(req, versionOnly);
  return sendToKitchen(actor, params.id, input.version ?? null, idempotencyKeyFrom(req));
});
