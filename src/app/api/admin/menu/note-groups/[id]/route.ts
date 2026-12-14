import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { deleteNoteGroup, noteGroupSchema, saveNoteGroup } from "@/modules/menu/options";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  await saveNoteGroup(actor, params.id, await readJson(req, noteGroupSchema));
  return { ok: true };
});

export const DELETE = api<{ id: string }>({ permission: P.MENU }, async ({ actor, params }) => {
  await deleteNoteGroup(actor, params.id);
  return { ok: true };
});
