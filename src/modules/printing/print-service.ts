import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { env } from "@/lib/env";
import { enqueue, registerJobHandler, PermanentJobError } from "@/modules/queue/queue";
import { publish } from "@/modules/realtime/bus";
import type { PaperWidth, PrintDoc } from "./document";
import { kitchenPrintBlock } from "./kitchen-print";
import { renderDoc } from "./render";
import { concatBytes, feedAndCut, initPrinter, openDrawer, rasterImage } from "./escpos";
import { sendToNetworkPrinter, writeToFile } from "./transport";

// In qua hàng đợi (0.9.4): bấm in trả lời ngay, việc in chạy nền, lỗi thì tự thử lại,
// mã chống trùng để không in lặp.

export interface PrintPayload {
  printerId: string;
  backupPrinterId?: string | null;
  kitchenPrintVersion?: number;
  doc: PrintDoc;
  copies?: number;
  openDrawer?: boolean;
  cut?: boolean;
  drawerOnly?: boolean; // chỉ mở két, không in (thu tiền mặt giữa chừng, 1B.3.13)
}

export async function queuePrint(
  input: PrintPayload & { branchId: string; dedupeKey?: string },
  tx?: Tx,
) {
  const { branchId, dedupeKey, ...payload } = input;
  return enqueue(
    { branchId, type: "print", payload, label: input.doc.title, dedupeKey, maxAttempts: 10 },
    tx,
  );
}

async function markPrinter(id: string, ok: boolean, error?: string) {
  const p = await prisma.printer.update({
    where: { id },
    data: ok
      ? { lastStatus: "ok", lastError: null, lastSeenAt: new Date() }
      : { lastStatus: "error", lastError: error?.slice(0, 500) ?? null },
  });
  publish({ type: "printer.status", branchId: p.branchId, data: { id, ok, error } });
}

export async function printNow(payload: PrintPayload, attempt = 1) {
  const primary = await prisma.printer.findUnique({ where: { id: payload.printerId } });
  if (!primary || primary.deletedAt)
    throw new PermanentJobError("Máy in đã bị xóa hoặc không tồn tại");
  // Máy chính lỗi từ lần thử thứ hai: chuyển sang máy dự phòng nếu có (1A.6.4).
  let printer = primary;
  if (attempt >= 2 && payload.backupPrinterId) {
    const backup = await prisma.printer.findUnique({ where: { id: payload.backupPrinterId } });
    if (backup && backup.active && !backup.deletedAt) printer = backup;
  }
  if (!printer.active) throw new PermanentJobError(`Máy in ${printer.name} đang ngừng dùng`);

  if (payload.drawerOnly) {
    try {
      if (printer.host !== "file")
        await sendToNetworkPrinter(
          printer.host,
          printer.port,
          concatBytes([initPrinter(), openDrawer()]),
        );
      await markPrinter(printer.id, true);
      return { printer: printer.name, drawer: true, usedBackup: printer.id !== primary.id };
    } catch (e) {
      await markPrinter(printer.id, false, e instanceof Error ? e.message : String(e));
      throw e;
    }
  }

  const rendered = await renderDoc(
    payload.doc,
    (printer.paperWidth === 58 ? 58 : 80) as PaperWidth,
  );
  const copies = Math.max(1, Math.min(payload.copies ?? 1, 5));
  try {
    if (printer.host === "file") {
      const dir = env().PRINT_DRY_RUN_DIR ?? "./tmp/print";
      const files: string[] = [];
      for (let i = 0; i < copies; i++)
        files.push(await writeToFile(dir, payload.doc.title, rendered.png));
      await markPrinter(printer.id, true);
      return { printer: printer.name, files, height: rendered.height };
    }
    const chunks: Uint8Array[] = [initPrinter()];
    if (payload.openDrawer) chunks.push(openDrawer());
    for (let i = 0; i < copies; i++) {
      chunks.push(rasterImage(rendered.bits, rendered.width, rendered.height));
      if (payload.cut !== false) chunks.push(feedAndCut());
    }
    await sendToNetworkPrinter(printer.host, printer.port, concatBytes(chunks));
    await markPrinter(printer.id, true);
    return {
      printer: printer.name,
      height: rendered.height,
      usedBackup: printer.id !== primary.id,
    };
  } catch (e) {
    await markPrinter(printer.id, false, e instanceof Error ? e.message : String(e));
    throw e;
  }
}

registerJobHandler("print", async (job) => {
  const skipped = await kitchenPrintBlock(job);
  if (skipped) return { skipped };
  return printNow(job.payload as unknown as PrintPayload, job.attempts + 1);
});
