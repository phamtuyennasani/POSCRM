import { api } from "@/server/api";
import { memberships } from "@/modules/extensions/branches";
export const GET = api({}, async ({ user }) => ({
  userId: user.userId,
  active: user.branchId,
  branches: await memberships(user.userId),
}));
