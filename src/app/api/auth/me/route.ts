import { api } from "@/server/api";
import { homePathFor } from "@/modules/auth/home";

export const GET = api({}, async ({ user }) => ({
  user: {
    id: user.userId,
    username: user.username,
    name: user.displayName,
    roleName: user.roleName,
    roleCode: user.roleCode,
    branchId: user.branchId,
    branchName: user.branchName,
    loginMethod: user.loginMethod,
  },
  grants: user.grants,
  home: homePathFor(user.grants),
  expiresAt: user.expiresAt,
}));
