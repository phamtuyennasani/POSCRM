import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { createUser, listUsersOf, userInputSchema } from "@/modules/users/users";

export const GET = api({ permission: P.SYSTEM, total: true }, async ({ branches }) => ({
  users: await listUsersOf(branches.map((b) => b.branchId)),
}));

export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) => {
  const input = await readJson(req, userInputSchema);
  const u = await createUser(actor, input);
  return { id: u.id };
});
