import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import { api } from "@/server/api";
import { homePathFor } from "@/modules/auth/home";

export const GET = api({}, async ({ user }) => ({
  user: {
    id: user.userId,
    qrAttendanceEnabled: user.roleCode === "WAITER" && qrAttendanceEnabled(),
    username: user.username,
    name: user.displayName,
    roleName: user.roleName,
    roleCode: user.roleCode,
    branchId: user.branchId,
    branchName: user.branchName,
    loginMethod: user.loginMethod,
    dutyManager: user.dutyManager,
  },
  grants: user.grants,
  home: homePathFor(user),
  expiresAt: user.expiresAt,
}));
