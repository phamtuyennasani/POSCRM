import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { mergeOrders } from "@/modules/orders/table-ops";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Ghép các đơn nguồn vào đơn này (1B.1.3); version là phiên bản của đơn đích
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const { version, ...input } = await readJson(req, body);
  return mergeOrders(actor, params.id, version ?? null, input as never, idempotencyKeyFrom(req));
});
