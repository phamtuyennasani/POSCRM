import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { bulkCreateTables, bulkTablesSchema } from "@/modules/tables/tables";

export const POST = api({ permission: P.MENU }, async ({ req, actor }) =>
  bulkCreateTables(actor, await readJson(req, bulkTablesSchema)),
);
