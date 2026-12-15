import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { dashboard } from "@/modules/reports/dashboard";
import { DASHBOARD_RANGES, type DashboardRange } from "@/modules/reports/shared";

// Trang Tổng quan (1B.5.4): số liệu cả quán, chỉ quản lý, chủ quán.
export const GET = api({}, async ({ req, user }) => {
  if (user.grants[P.REPORT] !== "ALL") throw forbidden("Chỉ quản lý, chủ quán xem số liệu cả quán");
  const r = new URL(req.url).searchParams.get("range") as DashboardRange | null;
  return dashboard(user.branchId, r && DASHBOARD_RANGES.includes(r) ? r : "today");
});
