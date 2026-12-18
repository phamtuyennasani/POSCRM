import { api } from "@/server/api";
import { requireFullReport } from "@/server/recon-api";
import { P } from "@/modules/auth/permissions";
import { anomaliesToday } from "@/modules/reports/anomalies";

// Số sự việc bất thường của hôm nay, hiện ở menu Quản lý (2.10.3).
export const GET = api({ permission: P.REPORT }, async ({ user }) => {
  requireFullReport(user, "Dấu hiệu bất thường");
  return { count: await anomaliesToday(user.branchId) };
});
