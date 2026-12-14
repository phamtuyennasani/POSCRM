import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { deleteRole, renameRole } from "@/modules/users/roles";

export const PATCH = api<{ id: string }>(
  { permission: P.SYSTEM },
  async ({ req, actor, params }) => {
    const { name } = await readJson(req, z.object({ name: z.string() }));
    await renameRole(actor, params.id, name);
    return { ok: true };
  },
);

export const DELETE = api<{ id: string }>({ permission: P.SYSTEM }, async ({ actor, params }) => {
  await deleteRole(actor, params.id);
  return { ok: true };
});
