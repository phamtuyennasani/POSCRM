import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listedPriceSchema, setListedPrice } from "@/modules/menu/products";
import { publish } from "@/modules/realtime/bus";
import { authorizeWithManager } from "@/server/orders-api";

// Sửa giá niêm yết từ thu ngân (2.6.5, quyết định 75): { price } hoặc { variants: [{ id, price }] }.
// Cần quyền sửa thực đơn; không có thì quản lý nhập PIN.
export const PUT = api<{ id: string }>({ anyOf: [P.ORDER, P.MENU] }, async (args) => {
  const input = await readJson(args.req, listedPriceSchema);
  const approvedBy = await authorizeWithManager(args, P.MENU);
  const r = await setListedPrice(args.actor, args.params.id, input, approvedBy);
  if (r.changed) publish({ type: "menu.changed", branchId: args.actor.branchId, data: {} });
  return r;
});
