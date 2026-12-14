import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { saveStation, stationSchema } from "@/modules/system/printers";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  await saveStation(actor, params.id, await readJson(req, stationSchema));
  return { ok: true };
});
