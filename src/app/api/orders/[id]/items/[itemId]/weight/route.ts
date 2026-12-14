import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setWeight } from "@/modules/orders/orders";
import { versionField } from "@/server/orders-api";

const body = z.object({ ...versionField, weight: z.union([z.number(), z.string()]) });

// Nhập cân thực tế (1A.4.7): thu ngân hoặc bếp (KE-HOACH 5.2)
export const POST = api<{ id: string; itemId: string }>(
  { anyOf: [P.ORDER, P.KITCHEN] },
  async ({ req, actor, params }) => {
    const input = await readJson(req, body);
    return setWeight(actor, params.id, input.version ?? null, params.itemId, input.weight);
  },
);
