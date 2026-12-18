import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { deletePriceList, priceListSchema, savePriceList } from "@/modules/price-lists/price-lists";
import { publish } from "@/modules/realtime/bus";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  const r = await savePriceList(actor, params.id, await readJson(req, priceListSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});

export const DELETE = api<{ id: string }>({ permission: P.MENU }, async ({ actor, params }) => {
  const r = await deletePriceList(actor, params.id);
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});
