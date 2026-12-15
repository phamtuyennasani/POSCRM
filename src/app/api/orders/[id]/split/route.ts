import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { splitOrder } from "@/modules/orders/table-ops";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Tách bàn (target.kind "table", 1B.1.5) hoặc tách hóa đơn cùng bàn (target.kind "bill", 1B.1.6).
// Gửi kèm Idempotency-Key để bấm hai lần không tạo hai đơn mới.
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const { version, ...input } = await readJson(req, body);
  return splitOrder(actor, params.id, version ?? null, input as never, idempotencyKeyFrom(req));
});
