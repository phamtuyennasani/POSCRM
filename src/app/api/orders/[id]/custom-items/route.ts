import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { addCustomItem, type customItemSchema } from "@/modules/orders/orders";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

// Món ngoài thực đơn chỉ dùng cho đơn này (1A.5.12): cần quyền sửa giá hoặc PIN quản lý
export const POST = api<{ id: string }>(
  { permission: P.PRICE_EDIT },
  async ({ req, actor, params, auth }) => {
    const raw = await readJson(req, z.object({}).passthrough());
    return addCustomItem(
      actor,
      params.id,
      raw as z.input<typeof customItemSchema>,
      auth?.approvedBy ?? null,
      idempotencyKeyFrom(req),
    );
  },
);
