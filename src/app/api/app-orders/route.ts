import { api, xlsxResponse } from "@/server/api";
import { requireFullReport } from "@/server/recon-api";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { writeAudit } from "@/modules/audit/audit";
import { reconLines, reconReport } from "@/modules/app-orders/receivables";
import { reconWorkbook } from "@/modules/reports/excel";

// Đối soát app theo kỳ (2.7.4): ?from&to là ngày bán hàng; thêm export=xlsx để tải Excel.
export const GET = api({ permission: P.REPORT }, async ({ req, user, actor }) => {
  requireFullReport(user);
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const report = await reconReport(user.branchId, sp);
  if (sp.export !== "xlsx") return report;
  const { lines } = await reconLines(user.branchId, null, report.from, report.to);
  await writeAudit(prisma, actor, {
    action: "data.export",
    entityType: "app_receivables",
    entityLabel: `Đối soát app (${lines.length} dòng)`,
  });
  return xlsxResponse(
    await reconWorkbook(report, lines),
    `doi-soat-app-${report.from}_${report.to}.xlsx`,
  );
});
