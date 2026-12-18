import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { openDrawerManually } from "@/modules/shifts/shifts";
import { drawerSchema } from "@/modules/shifts/shared";

// Nút "Mở két" của thu ngân (2.10.3): không gắn hóa đơn nên phải có lý do và quyền, hoặc PIN quản lý.
export const POST = api({ permission: P.DRAWER_OPEN }, async ({ req, actor, auth }) =>
  openDrawerManually(actor, await readJson(req, drawerSchema), auth?.approvedBy ?? null),
);
