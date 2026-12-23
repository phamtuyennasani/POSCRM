import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { mapLimit } from "@/lib/map-limit";
import { P } from "@/modules/auth/permissions";
import { dashboard } from "@/modules/reports/dashboard";
import { mergeDashboards } from "@/modules/reports/merge";
import { DASHBOARD_RANGES, type DashboardRange } from "@/modules/reports/shared";

// Trang Tổng quan (1B.5.4): số liệu cả quán, chỉ quản lý, chủ quán. Xem gộp thì cộng số của các chi nhánh.
export const GET = api({ total: true }, async ({ req, branches }) => {
  const full = branches.filter((b) => b.grants[P.REPORT] === "ALL");
  if (!full.length) throw forbidden("Chỉ quản lý, chủ quán xem số liệu cả quán");
  const r = new URL(req.url).searchParams.get("range") as DashboardRange | null;
  const range = r && DASHBOARD_RANGES.includes(r) ? r : "today";
  return mergeDashboards(
    await mapLimit(full, async (b) => ({
      branchId: b.branchId,
      data: await dashboard(b.branchId, range),
    })),
  );
});
