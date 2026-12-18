import { api, readJson } from "@/server/api";
import { requireFullReport } from "@/server/recon-api";
import { P } from "@/modules/auth/permissions";
import { receivePayout } from "@/modules/app-orders/receivables";
import { receiveSchema } from "@/modules/app-orders/shared";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

// Đánh dấu đã nhận tiền từ app cho các đơn đã chọn (2.7.4).
export const POST = api({ permission: P.REPORT }, async ({ req, user, actor }) => {
  requireFullReport(user);
  return receivePayout(actor, await readJson(req, receiveSchema), idempotencyKeyFrom(req));
});
