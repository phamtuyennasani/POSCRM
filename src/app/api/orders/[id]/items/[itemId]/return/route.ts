import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { returnItem } from "@/modules/orders/orders";
import { versionField } from "@/server/orders-api";

const body = z.object({
  ...versionField,
  restock: z.boolean().optional(),
  quantity: z.union([z.number(), z.string()]),
  reason: z.string().trim().max(255).nullable().optional(),
});

// Kiểm đồ (1A.4.19): khách trả lại trước khi thanh toán
export const POST = api<{ id: string; itemId: string }>(
  { permission: P.ORDER },
  async ({ req, actor, params }) => {
    const input = await readJson(req, body);
    return returnItem(
      actor,
      params.id,
      input.version ?? null,
      params.itemId,
      input.quantity,
      input.reason,
      input.restock,
    );
  },
);
