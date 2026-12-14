import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { serveItem } from "@/modules/orders/orders";
import { versionField } from "@/server/orders-api";

const body = z.object({ ...versionField, quantity: z.union([z.number(), z.string()]).optional() });

// Đã ra món cho khách (1A.4.18): để trống số lượng là ra hết
export const POST = api<{ id: string; itemId: string }>(
  { anyOf: [P.ORDER, P.KITCHEN] },
  async ({ req, actor, params }) => {
    const input = await readJson(req, body);
    return serveItem(actor, params.id, input.version ?? null, params.itemId, input.quantity);
  },
);
