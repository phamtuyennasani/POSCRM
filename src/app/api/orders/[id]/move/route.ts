import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { moveTable } from "@/modules/orders/table-ops";
import { versionField } from "@/server/orders-api";

// Bàn đích, cách chuyển được kiểm tra trong moveTable
const body = z.object(versionField).passthrough();

// Đổi riêng một bàn (move), chuyển cả đơn sang nhóm bàn mới (moveAll) hoặc ngồi thêm bàn (attach).
// Bàn đích có khách: lỗi CONFLICT, details.orderIds là các đơn trên bàn đó để hỏi ghép.
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const { version, ...input } = await readJson(req, body);
  return moveTable(actor, params.id, version ?? null, input as never);
});
