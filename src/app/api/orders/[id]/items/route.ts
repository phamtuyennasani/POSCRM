import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { addItems, type NewItem } from "@/modules/orders/orders";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionField } from "@/server/orders-api";

// Từng món được kiểm tra trong addItems (số lượng đổi sang phần nghìn đúng một lần)
const body = z.object({ ...versionField, items: z.array(z.unknown()).min(1).max(100) });

// Gọi món (1A.4.3): món vào đơn ở trạng thái nháp, chưa gửi bếp
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const input = await readJson(req, body);
  return addItems(
    actor,
    params.id,
    input.version ?? null,
    input.items as NewItem[],
    idempotencyKeyFrom(req),
  );
});
