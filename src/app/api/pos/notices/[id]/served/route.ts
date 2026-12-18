import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { serveFromNotice } from "@/modules/notifications/notifications";

// "Đã mang ra" ngay trên thông báo món xong (2.5.2, quyết định 67)
export const POST = api<{ id: string }>(
  { anyOf: [P.ORDER, P.KITCHEN] },
  async ({ actor, params }) => serveFromNotice(actor, params.id),
);
