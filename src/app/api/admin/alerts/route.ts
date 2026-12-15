import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { systemAlerts } from "@/modules/system/alerts";

// Cảnh báo hệ thống hiện ở đầu trang quản lý (1B.7.1, 1B.7.3).
export const GET = api({ permission: P.SYSTEM }, async ({ user }) => ({
  alerts: await systemAlerts(user.branchId),
}));
