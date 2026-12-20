import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { getFloor } from "@/modules/orders/queries";

// Sơ đồ bàn và đơn đang mở cho thu ngân, ứng dụng phục vụ (1A.5.3)
export const GET = api({ permission: P.ORDER }, async ({ actor }) =>
  getFloor(actor.branchId, actor.userId),
);
