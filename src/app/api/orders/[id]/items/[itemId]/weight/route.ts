import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setWeight } from "@/modules/orders/orders";
import { versionField, voidApproval } from "@/server/orders-api";

const body = z.object({
  ...versionField,
  weight: z.union([z.number(), z.string()]),
  reason: z.string().trim().max(255).nullable().optional(),
});

// Nhập cân thực tế (1A.4.7): thu ngân hoặc bếp (KE-HOACH 5.2). Món đã gửi bếp mà cân lại nhẹ hơn thì cần
// quyền "Hủy món đã gửi bếp" hoặc PIN quản lý (tiêu đề X-Approval).
export const POST = api<{ id: string; itemId: string }>(
  { anyOf: [P.ORDER, P.KITCHEN] },
  async ({ req, user, actor, params, meta }) => {
    const input = await readJson(req, body);
    return setWeight(
      actor,
      params.id,
      input.version ?? null,
      params.itemId,
      input.weight,
      input.reason,
      await voidApproval({ req, user, meta }),
    );
  },
);
