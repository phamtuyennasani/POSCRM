import { isAdmin } from "@/modules/auth/permissions";
import { api } from "@/server/api";
import { memberships } from "@/modules/extensions/branches";
export const GET = api({}, async ({ user }) => ({
  userId: user.userId,
  active: user.sessionBranchId ?? user.branchId,
  branches: isAdmin(user.roleCode) ? (await memberships(user.userId)).filter((b) => b.owner) : [],
}));
