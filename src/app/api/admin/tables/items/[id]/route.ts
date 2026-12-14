import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { deleteTable, saveTable, tableSchema } from "@/modules/tables/tables";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  await saveTable(actor, params.id, await readJson(req, tableSchema));
  return { ok: true };
});

export const DELETE = api<{ id: string }>({ permission: P.MENU }, async ({ actor, params }) => {
  await deleteTable(actor, params.id);
  return { ok: true };
});
