import { listPaymentMethods } from "@/modules/payments/methods";
import { api } from "@/server/api";
import { buyerDraft } from "@/modules/guest/forms";
import { prisma } from "@/lib/db";
import { P, hasFull } from "@/modules/auth/permissions";
import { getOrder } from "@/modules/orders/queries";
import { paymentBlockers } from "@/modules/orders/orders";
import { orderPriceInfo } from "@/modules/price-lists/order-pricing";

export const GET = api<{ id: string }>({ permission: P.ORDER }, async ({ actor, params, user }) => {
  const order = await getOrder(actor.branchId, params.id, user.userId);
  const [blockers, priceInfo, draft, methods] = await Promise.all([
    paymentBlockers(order.id),
    // Bảng giá đang áp cho món gọi thêm (2.6.4)
    order.status === "OPEN" ? orderPriceInfo(order.id) : null,
    order.status === "OPEN" && order.totals.paidTotal > 0 && hasFull(user.grants, P.PAYMENT)
      ? buyerDraft(prisma, actor.branchId, order.id)
      : null,
    user.roleCode === "WAITER"
      ? listPaymentMethods(actor.branchId, true).then((rows) =>
          rows.filter((m) => m.kind !== "APP").map((m) => m.kind),
        )
      : undefined,
  ]);
  return { methods, order: { ...order, buyerDraft: draft }, paymentBlockers: blockers, priceInfo };
});
