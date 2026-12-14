import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { createUser, listUsers, userInputSchema } from "@/modules/users/users";

export const GET = api({ permission: P.SYSTEM }, async ({ user }) => ({
  users: await listUsers(user.branchId),
}));

export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) => {
  const input = await readJson(req, userInputSchema);
  const u = await createUser(actor, input);
  return { id: u.id };
});
