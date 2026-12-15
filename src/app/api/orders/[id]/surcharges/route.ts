import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setOrderSurcharge } from "@/modules/orders/discounts";
import { versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Bật tắt một khoản thu khác trên đơn (1B.2.4): { surchargeId, active }
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const { version, ...input } = await readJson(req, body);
  return setOrderSurcharge(actor, params.id, version ?? null, input as never);
});
