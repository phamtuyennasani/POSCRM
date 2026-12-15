import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { getShift } from "@/modules/shifts/shifts";

// Xem lại một ca (1B.4.5): số liệu chụp lúc kết ca, phiếu thu chi, đối chiếu thẻ.
export const GET = api<{ id: string }>({}, async ({ user, params }) => {
  const scope = user.grants[P.REPORT];
  if (!scope && !user.grants[P.PAYMENT]) throw forbidden("Bạn không có quyền xem ca");
  return {
    shift: await getShift(user.branchId, params.id, scope === "ALL" ? undefined : user.userId),
  };
});
