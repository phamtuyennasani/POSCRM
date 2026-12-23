import { mapLimit } from "@/lib/map-limit";
import { api, xlsxResponse } from "@/server/api";
import { fullReport } from "@/server/recon-api";
import { P } from "@/modules/auth/permissions";
import { exported } from "@/modules/audit/query";
import { reconLines, reconReportIn, sumApps } from "@/modules/app-orders/receivables";
import { reconWorkbook } from "@/modules/reports/excel";

// Đối soát app theo kỳ (2.7.4): ?from&to là ngày bán hàng; thêm export=xlsx để tải Excel. Trang Quản lý đang xem
// tất cả chi nhánh thì cộng mọi nơi theo từng app; tệp Excel ghi riêng từng chi nhánh.
export const GET = api({ permission: P.REPORT, total: true }, async ({ req, branches, actor }) => {
  const full = fullReport(branches);
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const report = await reconReportIn(
    full.map((b) => b.branchId),
    sp,
  );
  if (sp.export !== "xlsx") return full.length > 1 ? sumApps(report) : report;
  const parts = await mapLimit(full, (b) => reconLines(b.branchId, null, report.from, report.to));
  const lines = parts.flatMap((p) => p.lines);
  await exported(actor, full, "app_receivables", (branchId) => {
    const count = lines.filter((l) => l.branchId === branchId).length;
    return `Đối soát app (${count} dòng)`;
  });
  const names = new Map(full.map((b) => [b.branchId, b.branchName]));
  return xlsxResponse(
    await reconWorkbook(report, lines, full.length > 1 ? (id) => names.get(id) ?? "" : undefined),
    `doi-soat-app-${report.from}_${report.to}.xlsx`,
  );
});
