import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { returnItem } from "@/modules/orders/orders";
import { versionField, voidApproval } from "@/server/orders-api";

const body = z.object({
  ...versionField,
  restock: z.boolean().optional(),
  quantity: z.union([z.number(), z.string()]),
  reason: z.string().trim().max(255).nullable().optional(),
});

// Kiểm đồ (1A.4.19): khách trả lại trước khi thanh toán. Món qua bếp cần quyền "Hủy món đã gửi bếp" hoặc
// PIN quản lý (tiêu đề X-Approval); returnItem xem món thuộc loại nào rồi mới đòi.
export const POST = api<{ id: string; itemId: string }>(
  { permission: P.ORDER },
  async ({ req, user, actor, params, meta }) => {
    const input = await readJson(req, body);
    return returnItem(
      actor,
      params.id,
      input.version ?? null,
      params.itemId,
      input.quantity,
      input.reason,
      input.restock,
      await voidApproval({ req, user, meta }),
    );
  },
);
