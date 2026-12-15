import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listSurcharges, saveSurcharge, surchargeSchema } from "@/modules/orders/surcharges";

// Các khoản thu khác (1B.2.4), ở trang Cài đặt chung, thẻ "Thuế, thu khác"
export const GET = api({ permission: P.SYSTEM }, async ({ actor }) => ({
  surcharges: await listSurcharges(actor.branchId),
}));

export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) => {
  return saveSurcharge(actor, null, await readJson(req, surchargeSchema));
});
