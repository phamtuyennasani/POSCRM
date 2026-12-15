import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { kitchenAction } from "@/modules/kitchen/actions";
import { kitchenActionSchema } from "@/modules/kitchen/shared";

// Bếp đổi trạng thái món (2.3.3): bắt đầu, xong một suất hoặc hết, sửa bấm nhầm, đã mang ra.
export const POST = api({ permission: P.KITCHEN }, async ({ req, actor }) => {
  const input = await readJson(req, kitchenActionSchema);
  return kitchenAction(actor, input);
});
