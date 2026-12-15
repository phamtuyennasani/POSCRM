import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { reprintRefund } from "@/modules/refunds/refunds";

// In lại phiếu hoàn (2.2.5). Người chỉ xem "của mình" chỉ in lại phiếu mình lập.
export const POST = api<{ id: string }>(
  { anyOf: [P.PAYMENT, P.REFUND] },
  async ({ user, actor, params }) =>
    reprintRefund(
      actor,
      params.id,
      user.grants[P.REPORT] === "ALL" || user.grants[P.REFUND] ? undefined : user.userId,
    ),
);
