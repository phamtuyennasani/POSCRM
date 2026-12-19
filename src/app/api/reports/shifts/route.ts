import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { addDays } from "@/modules/reports/shared";
import { listShifts } from "@/modules/shifts/shifts";

// Chỉ trả thông tin cần để chọn ca, giữ API vận hành ca trong mạng quán.
export const GET = api({}, async ({ user }) => {
  if (user.grants[P.REPORT] !== "ALL") throw forbidden();
  const from = addDays(await today(user.branchId), -13);
  const rows = await listShifts(user.branchId, { from });
  return {
    shifts: rows.map(({ id, name, status, openedBy, openedAt, closedAt }) => ({
      id,
      name,
      status,
      openedBy,
      openedAt,
      closedAt,
    })),
  };
});
