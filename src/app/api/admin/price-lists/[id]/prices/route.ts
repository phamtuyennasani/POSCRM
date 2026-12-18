import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { priceItemsSchema, savePriceItems } from "@/modules/price-lists/price-lists";
import { publish } from "@/modules/realtime/bus";

// Lưu các giá vừa sửa của một bảng giá (2.6.3): chỉ gửi ô đã đổi; giá null là theo giá niêm yết.
export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  const r = await savePriceItems(actor, params.id, await readJson(req, priceItemsSchema));
  if (r.changed) publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});
