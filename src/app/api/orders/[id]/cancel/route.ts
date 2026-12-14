import { z } from "zod";
import { api, approvalFromHeaders, readJson } from "@/server/api";
import { authorize } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { cancelOrder, orderHasSentItems } from "@/modules/orders/orders";
import { versionField } from "@/server/orders-api";

const body = z.object({
  ...versionField,
  reason: z.string().trim().min(1, "Phải nhập lý do hủy đơn").max(255),
});

// Hủy đơn chưa thanh toán (1A.4.17). Đơn đã có món gửi bếp thì cần quyền hủy món hoặc PIN quản lý.
export const POST = api<{ id: string }>(
  { permission: P.ORDER },
  async ({ req, actor, params, user, meta }) => {
    const input = await readJson(req, body);
    let approvedBy: { id: string; name: string } | null = null;
    if (await orderHasSentItems(params.id)) {
      approvedBy = (await authorize(user, P.VOID_DISCOUNT, approvalFromHeaders(req), meta))
        .approvedBy;
    }
    return cancelOrder(actor, params.id, input.version ?? null, input.reason, approvedBy);
  },
);
