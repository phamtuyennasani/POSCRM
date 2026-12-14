import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { cancelReasonSchema, saveCancelReason } from "@/modules/orders/config";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  return saveCancelReason(actor, params.id, await readJson(req, cancelReasonSchema));
});
