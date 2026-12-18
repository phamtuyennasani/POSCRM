import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { getOrder } from "@/modules/orders/queries";
import { paymentBlockers } from "@/modules/orders/orders";
import { orderPriceInfo } from "@/modules/price-lists/order-pricing";

export const GET = api<{ id: string }>({ permission: P.ORDER }, async ({ actor, params }) => {
  const order = await getOrder(actor.branchId, params.id);
  const [blockers, priceInfo] = await Promise.all([
    paymentBlockers(order.id),
    // Bảng giá đang áp cho món gọi thêm (2.6.4)
    order.status === "OPEN" ? orderPriceInfo(order.id) : null,
  ]);
  return { order, paymentBlockers: blockers, priceInfo };
});
