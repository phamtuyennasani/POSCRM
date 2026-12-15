import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { completeOrder, completeSchema } from "@/modules/payments/payments";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionField } from "@/server/orders-api";

const body = z.object({ ...versionField, ...completeSchema.shape });

// Hoàn tất đơn đã thu đủ mà chưa đóng (đơn 0 đồng, hoặc tổng giảm đúng bằng số đã thu).
export const POST = api<{ id: string }>(
  { permission: P.PAYMENT },
  async ({ req, actor, params }) => {
    const { version, ...input } = await readJson(req, body);
    return completeOrder(actor, params.id, version ?? null, input, idempotencyKeyFrom(req));
  },
);
