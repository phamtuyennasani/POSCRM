import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { saveStation, stationSchema } from "@/modules/system/printers";

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const s = await saveStation(actor, null, await readJson(req, stationSchema));
  return { id: s.id };
});
