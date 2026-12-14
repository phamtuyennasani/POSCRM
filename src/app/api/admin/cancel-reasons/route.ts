import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { cancelReasonSchema, listCancelReasons, saveCancelReason } from "@/modules/orders/config";

export const GET = api({ permission: P.MENU }, async ({ actor }) => ({
  reasons: await listCancelReasons(actor.branchId),
}));

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  return saveCancelReason(actor, null, await readJson(req, cancelReasonSchema));
});
