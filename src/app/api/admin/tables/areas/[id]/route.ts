import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { areaSchema, saveArea } from "@/modules/tables/tables";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  await saveArea(actor, params.id, await readJson(req, areaSchema));
  return { ok: true };
});
