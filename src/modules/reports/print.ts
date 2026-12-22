import "server-only";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { salesReportDoc } from "@/modules/printing/docs";
import { storeInfo } from "@/modules/printing/template-service";
import { counterOutput, printAtCounter } from "@/modules/printing/receipt-printer";
import type { SalesReport } from "./shared";

/** In báo cáo ngày hoặc ca ra khổ giấy cuộn như hóa đơn, ghi nhật ký. */
export async function printSalesReport(actor: AuditActor, report: SalesReport) {
  const printed = await printAtCounter(await counterOutput(actor.branchId), {
    branchId: actor.branchId,
    doc: salesReportDoc(report, await storeInfo(actor.branchId)),
    dedupeKey: `print:report:${newId()}`,
  });
  await writeAudit(prisma, actor, {
    action: "report.print",
    entityType: "report",
    entityLabel: report.title,
  });
  return printed;
}
