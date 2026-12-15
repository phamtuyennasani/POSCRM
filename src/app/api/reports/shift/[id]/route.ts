import { api, xlsxResponse } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { writeAudit } from "@/modules/audit/audit";
import { shiftReport } from "@/modules/reports/sales";
import { reportWorkbook } from "@/modules/reports/excel";
import { printSalesReport } from "@/modules/reports/print";

// Báo cáo ca (1B.5.2): người chỉ xem "ca của mình" chỉ xem được ca mình mở hoặc kết.
function onlyUser(user: { grants: Record<string, string>; userId: string }) {
  const scope = user.grants[P.REPORT];
  if (!scope) throw forbidden("Bạn không có quyền xem báo cáo");
  return scope === "OWN" ? user.userId : undefined;
}

export const GET = api<{ id: string }>({}, async ({ req, user, params, actor }) => {
  const report = await shiftReport(user.branchId, params.id, onlyUser(user));
  if (new URL(req.url).searchParams.get("export") !== "xlsx") return { report };
  await writeAudit(prisma, actor, {
    action: "data.export",
    entityType: "report",
    entityLabel: `Báo cáo ${report.title}`,
  });
  return xlsxResponse(await reportWorkbook(report), `bao-cao-ca-${report.day ?? ""}.xlsx`);
});

export const POST = api<{ id: string }>({}, async ({ user, params, actor }) =>
  printSalesReport(actor, await shiftReport(user.branchId, params.id, onlyUser(user))),
);
