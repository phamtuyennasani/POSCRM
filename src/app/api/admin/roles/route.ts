import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { createRole, listRoles } from "@/modules/users/roles";

export const GET = api({ permission: P.SYSTEM }, async ({ user }) => ({
  roles: await listRoles(user.branchId),
}));

export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) => {
  const body = await readJson(
    req,
    z.object({ name: z.string(), copyFromId: z.string().length(26).nullish() }),
  );
  const role = await createRole(actor, body.name, body.copyFromId);
  return { id: role.id };
});
