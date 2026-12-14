import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { reprintKitchenTicket } from "@/modules/orders/kitchen";

// In lại phiếu bếp (1A.6.4)
export const POST = api<{ id: string }>(
  { anyOf: [P.ORDER, P.KITCHEN] },
  async ({ actor, params }) => {
    return reprintKitchenTicket(actor.branchId, params.id);
  },
);
