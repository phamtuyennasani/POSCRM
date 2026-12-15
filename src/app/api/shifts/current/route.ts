import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { currentShift, shiftStatus } from "@/modules/shifts/shifts";

// Ca đang mở của quán cho màn thu ngân. Người không thu tiền chỉ thấy ca có mở hay không.
export const GET = api({}, async ({ user }) => {
  if (user.grants[P.PAYMENT] || user.grants[P.REPORT] === "ALL") return currentShift(user.branchId);
  return { status: await shiftStatus(user.branchId) };
});
