import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { priceListPage, priceListSchema, savePriceList } from "@/modules/price-lists/price-lists";
import { publish } from "@/modules/realtime/bus";

// Trang "Kênh bán, bảng giá" (2.6.1 đến 2.6.3)
export const GET = api({ permission: P.MENU }, async ({ actor }) => priceListPage(actor.branchId));

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const r = await savePriceList(actor, null, await readJson(req, priceListSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});
