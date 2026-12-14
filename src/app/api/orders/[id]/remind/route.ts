import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { remindKitchen } from "@/modules/orders/orders";

const body = z.object({ itemIds: z.array(z.string().length(26)).min(1).max(100) });

// Nhắc bếp món làm lâu (1A.4.21)
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const input = await readJson(req, body);
  return remindKitchen(actor, params.id, input.itemIds);
});
