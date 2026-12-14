import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listPrintersAndStations, printerSchema, savePrinter } from "@/modules/system/printers";

export const GET = api({ permission: P.MENU }, async ({ user }) =>
  listPrintersAndStations(user.branchId),
);

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const p = await savePrinter(actor, null, await readJson(req, printerSchema));
  return { id: p.id };
});
