import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { reprintShift } from "@/modules/shifts/shifts";

// In lại phiếu bàn giao ca (1B.4.5), ghi nhật ký.
export const POST = api<{ id: string }>({}, async ({ user, actor, params }) => {
  const scope = user.grants[P.REPORT];
  if (!scope && !user.grants[P.PAYMENT]) throw forbidden("Bạn không có quyền in phiếu bàn giao ca");
  return reprintShift(actor, params.id, scope === "ALL" ? undefined : user.userId);
});
