import { api, readJson } from "@/server/api";
import { requireFullReport } from "@/server/recon-api";
import { P } from "@/modules/auth/permissions";
import { voidReceipt } from "@/modules/app-orders/receivables";
import { voidReceiptSchema } from "@/modules/app-orders/shared";

// Hủy lần nhận đánh dấu nhầm (2.7.4): các đơn trở về chưa nhận.
export const POST = api<{ id: string }>(
  { permission: P.REPORT },
  async ({ req, user, actor, params }) => {
    requireFullReport(user);
    const { reason } = await readJson(req, voidReceiptSchema);
    return voidReceipt(actor, params.id, reason);
  },
);
