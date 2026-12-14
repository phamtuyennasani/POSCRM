import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { areaSchema, saveArea } from "@/modules/tables/tables";

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const a = await saveArea(actor, null, await readJson(req, areaSchema));
  return { id: a.id };
});
