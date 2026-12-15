import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { orderCustomerSchema, setOrderCustomer } from "@/modules/payments/customers";
import { versionField } from "@/server/orders-api";

const body = z.object({ ...versionField, ...orderCustomerSchema.shape });

// Gắn hoặc bỏ khách hàng khỏi đơn (1B.3.8)
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const input = await readJson(req, body);
  return setOrderCustomer(actor, params.id, input.version ?? null, input.customerId);
});
