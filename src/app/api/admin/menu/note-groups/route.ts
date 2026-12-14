import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listNoteGroups, noteGroupSchema, saveNoteGroup } from "@/modules/menu/options";

export const GET = api({ permission: P.MENU }, async ({ user }) => ({
  groups: await listNoteGroups(user.branchId),
}));

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const g = await saveNoteGroup(actor, null, await readJson(req, noteGroupSchema));
  return { id: g.id };
});
