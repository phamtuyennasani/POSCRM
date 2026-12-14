import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listKitchenTickets } from "@/modules/orders/kitchen";

// Lịch sử gửi bếp của đơn (1A.5.14)
export const GET = api<{ id: string }>({ permission: P.ORDER }, async ({ actor, params }) => {
  return { tickets: await listKitchenTickets(actor.branchId, params.id) };
});
