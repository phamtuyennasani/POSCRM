import { mapLimit } from "@/lib/map-limit";
import { api } from "@/server/api";
import { requireFullReport } from "@/server/recon-api";
import { P } from "@/modules/auth/permissions";
import { anomaliesToday } from "@/modules/reports/anomalies";

// Số sự việc bất thường của hôm nay, hiện ở menu Quản lý (2.10.3).
export const GET = api({ permission: P.REPORT, total: true }, async ({ user, branches }) => {
  requireFullReport(user, "Dấu hiệu bất thường");
  const counts = await mapLimit(branches, (b) => anomaliesToday(b.branchId));
  return { count: counts.reduce((sum, n) => sum + n, 0) };
});
