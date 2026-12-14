import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { saveTable, tableSchema } from "@/modules/tables/tables";

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const t = await saveTable(actor, null, await readJson(req, tableSchema));
  return { id: t.id };
});
