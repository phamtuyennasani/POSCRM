import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { printerSchema, savePrinter } from "@/modules/system/printers";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  await savePrinter(actor, params.id, await readJson(req, printerSchema));
  return { ok: true };
});
