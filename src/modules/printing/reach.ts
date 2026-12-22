import "server-only";
import { prisma } from "@/lib/db";
import type { PrintAgent, Printer } from "@/generated/prisma/client";
import { PermanentJobError } from "@/modules/queue/queue";
import type { PrintPayload } from "./commands";

// Máy in nào dùng được lúc này (8B.6). Máy in qua trạm chỉ dùng được khi trạm còn liên lạc.

/** Trạm hỏi việc ít nhất 20 giây một lần; quá 30 giây không thấy là mất kết nối (8B.8). */
export const AGENT_OFFLINE_MS = 30_000;

export type PrinterWithAgent = Printer & { agent: PrintAgent | null };

export function agentAlive(
  a: Pick<PrintAgent, "deletedAt" | "lastSeenAt"> | null | undefined,
  now = Date.now(),
) {
  return !!a && !a.deletedAt && !!a.lastSeenAt && now - a.lastSeenAt.getTime() <= AGENT_OFFLINE_MS;
}

/** Trạng thái cho người xem: máy in qua trạm mà trạm mất kết nối thì coi như lỗi. */
export function printerState(p: PrinterWithAgent, now = Date.now()) {
  if (p.via === "agent") {
    if (!p.agent || p.agent.deletedAt)
      return { ok: false, error: "Trạm in của máy này đã bị gỡ. Chọn trạm khác cho máy in." };
    if (!agentAlive(p.agent, now))
      return { ok: false, error: `Trạm in ${p.agent.name} đang mất kết nối.` };
  }
  return { ok: p.lastStatus !== "error", error: p.lastStatus === "error" ? p.lastError : null };
}

export function reachable(p: PrinterWithAgent, now = Date.now()) {
  return p.active && !p.deletedAt && (p.via !== "agent" || agentAlive(p.agent, now));
}

export function printerWithAgent(id: string) {
  return prisma.printer.findUnique({ where: { id }, include: { agent: true } });
}

/**
 * Chọn máy cho một lần in. Máy chính lỗi từ lần thử thứ hai, hoặc trạm của nó mất kết nối, thì sang máy
 * dự phòng nếu máy đó dùng được (1A.6.4, 8B.6).
 */
export async function pickPrinter(payload: PrintPayload, attempt: number) {
  const primary = await printerWithAgent(payload.printerId);
  if (!primary || primary.deletedAt)
    throw new PermanentJobError("Máy in đã bị xóa hoặc không tồn tại");
  let printer = primary;
  if (payload.backupPrinterId && (attempt >= 2 || !reachable(primary))) {
    const backup = await printerWithAgent(payload.backupPrinterId);
    if (backup && reachable(backup)) printer = backup;
  }
  if (!printer.active) throw new PermanentJobError(`Máy in ${printer.name} đang ngừng dùng`);
  if (printer.via === "agent" && (!printer.agent || printer.agent.deletedAt))
    throw new PermanentJobError(
      `Máy in ${printer.name} gắn với trạm in đã gỡ. Chọn trạm khác cho máy in rồi bấm Chạy lại.`,
    );
  return { primary, printer };
}
