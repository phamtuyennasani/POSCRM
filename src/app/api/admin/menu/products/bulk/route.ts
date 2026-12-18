import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { bulkSchema, bulkUpdateProducts } from "@/modules/menu/products";
import { publish } from "@/modules/realtime/bus";

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const r = await bulkUpdateProducts(actor, await readJson(req, bulkSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});
