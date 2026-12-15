import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { openDrawerForCount } from "@/modules/shifts/shifts";

// Mở két để đếm tiền khi kết ca; ghi nhật ký "mở két".
export const POST = api<{ id: string }>({ permission: P.PAYMENT }, async ({ actor, params }) =>
  openDrawerForCount(actor, params.id),
);
