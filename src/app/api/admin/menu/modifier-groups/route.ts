import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listModifierGroups, modifierGroupSchema, saveModifierGroup } from "@/modules/menu/options";

export const GET = api({ permission: P.MENU }, async ({ user }) => ({
  groups: await listModifierGroups(user.branchId),
}));

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const g = await saveModifierGroup(actor, null, await readJson(req, modifierGroupSchema));
  return { id: g.id };
});
