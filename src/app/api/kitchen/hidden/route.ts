import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setKitchenHidden } from "@/modules/kitchen/actions";
import { kitchenHiddenSchema } from "@/modules/kitchen/shared";
import { authorizeWithManager } from "@/server/orders-api";

// Ẩn, hiện món trên màn bếp (2.3.8, quyết định 63): cần quyền sửa thực đơn, không có thì PIN quản lý.
export const POST = api({ permission: P.KITCHEN }, async (args) => {
  const input = await readJson(args.req, kitchenHiddenSchema);
  const approvedBy = await authorizeWithManager(args, P.MENU);
  return setKitchenHidden(args.actor, input.productId, input.hidden, approvedBy);
});
