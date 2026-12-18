import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import {
  deleteModifierGroup,
  modifierGroupSchema,
  saveModifierGroup,
} from "@/modules/menu/options";
import { publish } from "@/modules/realtime/bus";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  await saveModifierGroup(actor, params.id, await readJson(req, modifierGroupSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return { ok: true };
});

export const DELETE = api<{ id: string }>({ permission: P.MENU }, async ({ actor, params }) => {
  await deleteModifierGroup(actor, params.id);
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return { ok: true };
});
