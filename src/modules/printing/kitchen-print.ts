import "server-only";
import { prisma, type Tx } from "@/lib/db";
import type { OutboxJob } from "@/generated/prisma/client";
import { SETTINGS } from "@/modules/settings/registry";

export const PRINT_OFF = "Quán đang tắt in phiếu bếp.";

// Chỉ đổi phiên khi chủ quán đổi công tắc. Không in dồn phiếu chờ thử lại
// nếu quán đã tắt rồi bật lại trong lúc máy in mất kết nối.
export async function kitchenPrintVersion(branchId: string, db: Tx | typeof prisma = prisma) {
  const key = "kitchen.printEnabled";
  const row = await db.setting.findUnique({ where: { branchId_key: { branchId, key } } });
  const enabled = typeof row?.value === "boolean" ? row.value : SETTINGS[key].default;
  return enabled ? (row?.updatedAt.getTime() ?? 0) : null;
}

export async function kitchenPrintBlock(job: OutboxJob) {
  if (job.type !== "print") return null;
  const payload = job.payload as { kitchenPrintVersion?: number };
  // Trước khi có công tắc, phiếu gốc dùng mã kt: còn lệnh in lại
  // không có mã và luôn ghi trường backupPrinterId, kể cả khi null.
  const legacy =
    job.dedupeKey?.startsWith("kt:") || (!job.dedupeKey && "backupPrinterId" in payload);
  if (payload.kitchenPrintVersion === undefined && !legacy) return null;
  const current = await kitchenPrintVersion(job.branchId);
  if (current === null) return PRINT_OFF;
  if (current !== (payload.kitchenPrintVersion ?? 0))
    return "Lệnh cũ đã dừng khi tắt in phiếu bếp. Có thể in lại từ lịch sử đơn.";
  return null;
}

export function kitchenPrintSkipped(job: OutboxJob) {
  const result = job.result as { skipped?: unknown } | null;
  return job.type === "print" && job.status === "DONE" && typeof result?.skipped === "string"
    ? result.skipped
    : null;
}
