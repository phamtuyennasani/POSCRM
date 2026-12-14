import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { bulkSchema, bulkUpdateProducts } from "@/modules/menu/products";

export const POST = api({ permission: P.MENU }, async ({ req, actor }) =>
  bulkUpdateProducts(actor, await readJson(req, bulkSchema)),
);
