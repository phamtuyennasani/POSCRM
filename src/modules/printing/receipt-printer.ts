import "server-only";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { kickWorker } from "@/modules/queue/queue";
import { queuePrint } from "./print-service";

// Máy in hóa đơn tại quầy thu ngân: in hóa đơn, tạm tính, phiếu thu chi, phiếu bàn giao ca và mở két.

/** Máy in đầu tiên đang dùng có chọn "in hóa đơn". */
export async function receiptPrinter(branchId: string) {
  const printers = await prisma.printer.findMany({
    where: { branchId, active: true, deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  return (
    printers.find(
      (p) => Array.isArray(p.purposes) && (p.purposes as string[]).includes("receipt"),
    ) ?? null
  );
}

export const NO_RECEIPT_PRINTER =
  "Chưa có máy in hóa đơn. Vào Quản lý → Máy in, chọn một máy dùng để in hóa đơn.";

/** Mở két không in (thu tiền mặt khi đơn chưa đủ, mở ca, đếm tiền kết ca). */
export async function openCashDrawer(branchId: string, dedupeKey: string) {
  const printer = await receiptPrinter(branchId);
  if (!printer) throw notFound(NO_RECEIPT_PRINTER);
  await queuePrint({
    branchId,
    printerId: printer.id,
    doc: { title: "Mở két tiền", blocks: [] },
    drawerOnly: true,
    dedupeKey,
  });
  kickWorker();
}
