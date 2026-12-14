import { api, readUpload } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { importTables } from "@/modules/tables/tables";

export const POST = api({ permission: P.MENU }, async ({ req, actor }) =>
  importTables(actor, await readUpload(req)),
);
