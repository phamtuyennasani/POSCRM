import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { alertsOf } from "@/modules/system/alerts";

// Cảnh báo hệ thống hiện ở đầu trang quản lý (1B.7.1).
export const GET = api({ permission: P.SYSTEM, total: true }, async ({ branches }) => ({
  alerts: await alertsOf(branches),
}));
