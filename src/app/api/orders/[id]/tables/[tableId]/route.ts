import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { detachTable } from "@/modules/orders/table-ops";
import { versionFromUrl } from "@/server/orders-api";

// Bỏ một bàn khỏi đơn ngồi nhiều bàn (1B.1.4), ?version=...
export const DELETE = api<{ id: string; tableId: string }>(
  { permission: P.ORDER },
  async ({ req, actor, params }) => {
    return detachTable(actor, params.id, versionFromUrl(req), params.tableId);
  },
);
