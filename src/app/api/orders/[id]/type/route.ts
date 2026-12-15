import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { changeOrderType } from "@/modules/orders/table-ops";
import { versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Đổi loại đơn giữa tại bàn và mang về (1B.1.2)
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const { version, ...input } = await readJson(req, body);
  return changeOrderType(actor, params.id, version ?? null, input as never);
});
