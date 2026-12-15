import "server-only";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { newId } from "@/lib/id";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { kickWorker } from "@/modules/queue/queue";
import { queuePrint } from "@/modules/printing/print-service";
import { salesReportDoc } from "@/modules/printing/docs";
import { storeInfo } from "@/modules/printing/template-service";
import { NO_RECEIPT_PRINTER, receiptPrinter } from "@/modules/printing/receipt-printer";
import type { SalesReport } from "./shared";

/** In báo cáo ngày hoặc ca ra máy in hóa đơn (khổ giấy cuộn), ghi nhật ký. */
export async function printSalesReport(actor: AuditActor, report: SalesReport) {
  const printer = await receiptPrinter(actor.branchId);
  if (!printer) throw notFound(NO_RECEIPT_PRINTER);
  await queuePrint({
    branchId: actor.branchId,
    printerId: printer.id,
    doc: salesReportDoc(report, await storeInfo(actor.branchId)),
    dedupeKey: `print:report:${newId()}`,
  });
  kickWorker();
  await writeAudit(prisma, actor, {
    action: "report.print",
    entityType: "report",
    entityLabel: report.title,
  });
  return { printer: printer.name };
}
