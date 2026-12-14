import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { getOrder } from "@/modules/orders/queries";
import { paymentBlockers } from "@/modules/orders/orders";

export const GET = api<{ id: string }>({ permission: P.ORDER }, async ({ actor, params }) => {
  const order = await getOrder(actor.branchId, params.id);
  return { order, paymentBlockers: await paymentBlockers(order.id) };
});
