import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { env } from "@/lib/env";
import { enqueue, Handoff, registerJobHandler } from "@/modules/queue/queue";
import { publish } from "@/modules/realtime/bus";
import { printCommands, type PrintPayload } from "./commands";
import { kitchenPrintBlock } from "./kitchen-print";
import { pickPrinter } from "./reach";
import { sendToNetworkPrinter, writeToFile } from "./transport";

// In qua hàng đợi (0.9.4): bấm in trả lời ngay, việc in chạy nền, lỗi thì tự thử lại,
// mã chống trùng để không in lặp.

export type { PrintPayload } from "./commands";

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

export async function markPrinter(id: string, ok: boolean, error?: string) {
  const p = await prisma.printer.update({
    where: { id },
    data: ok
      ? { lastStatus: "ok", lastError: null, lastSeenAt: new Date() }
      : { lastStatus: "error", lastError: error?.slice(0, 500) ?? null },
  });
  publish({ type: "printer.status", branchId: p.branchId, data: { id, ok, error } });
}

registerJobHandler("print", async (job) => {
  const skipped = await kitchenPrintBlock(job);
  if (skipped) return { skipped };
  const payload = job.payload as unknown as PrintPayload;
  const { primary, printer } = await pickPrinter(payload, job.attempts + 1);
  // Máy in nằm trong mạng của chi nhánh: để phiếu chờ trạm in tới lấy (8B.3).
  if (printer.via === "agent") return new Handoff({ status: "WAITING", printerId: printer.id });

  const usedBackup = printer.id !== primary.id;
  try {
    const out = await printCommands(payload, printer.paperWidth, {
      maybePrinted: !!job.maybePrintedBy,
    });
    if (printer.host === "file") {
      const files: string[] = [];
      if (out.png)
        for (let i = 0; i < out.copies; i++)
          files.push(
            await writeToFile(env().PRINT_DRY_RUN_DIR ?? "./tmp/print", payload.doc.title, out.png),
          );
      await markPrinter(printer.id, true);
      return payload.drawerOnly
        ? { printer: printer.name, drawer: true, usedBackup }
        : { printer: printer.name, files, height: out.height };
    }
    await sendToNetworkPrinter(printer.host, printer.port, out.bytes);
    await markPrinter(printer.id, true);
    return payload.drawerOnly
      ? { printer: printer.name, drawer: true, usedBackup }
      : { printer: printer.name, height: out.height, usedBackup };
  } catch (e) {
    await markPrinter(printer.id, false, e instanceof Error ? e.message : String(e));
    throw e;
  }
});
