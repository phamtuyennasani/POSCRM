import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listCancelReasons } from "@/modules/orders/config";

// Lý do hủy đang dùng, cho hộp thoại hủy món, hủy đơn
export const GET = api({ permission: P.ORDER }, async ({ actor }) => ({
  reasons: await listCancelReasons(actor.branchId, true),
}));
