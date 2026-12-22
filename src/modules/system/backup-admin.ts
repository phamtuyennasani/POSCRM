import "server-only";
import path from "node:path";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { badRequest } from "@/lib/errors";
import { shopOrigin } from "@/modules/access/zone";
import type { AuditActor } from "@/modules/audit/audit";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { SETTINGS } from "@/modules/settings/registry";
import { checkWritableDir, listBackups } from "./backup-core";
import { BACKUP_REASONS, type BackupJobResult } from "./backup-job";
import { backupStatus } from "./alerts";

// Tab "Sao lưu" (1B.7.1): cài đặt, lịch sử các lần sao lưu kèm kết quả chép ra ổ ngoài.

export type BackupRowState =
  | "scheduled"
  | "running"
  | "retrying"
  | "failed"
  | "done"
  | "copying"
  | "copied"
  | "copy_retrying"
  | "copy_failed";

export interface BackupRow {
  id: string;
  at: string;
  reason: string;
  state: BackupRowState;
  file: string | null;
  bytes: number | null;
  error: string | null;
  /** Việc cần bấm "Chạy lại" khi lỗi (sao lưu hoặc chép ra ổ ngoài). */
  retryJobId: string | null;
}

export async function backupOverview(branchId: string) {
  const s = await getSettings(branchId);
  const dir = path.resolve(env().BACKUP_DIR);
  const jobs = await prisma.outboxJob.findMany({
    where: { branchId, type: "backup" },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  const copyIds = jobs
    .map((j) => (j.result as Partial<BackupJobResult> | null)?.copyJobId)
    .filter((x): x is string => !!x);
  const copies = new Map(
    (await prisma.outboxJob.findMany({ where: { id: { in: copyIds } } })).map((c) => [c.id, c]),
  );
  const rows: BackupRow[] = jobs.map((j) => {
    const payload = (j.payload ?? {}) as { reason?: string };
    const result = (j.result ?? null) as Partial<BackupJobResult> | null;
    const copy = result?.copyJobId ? copies.get(result.copyJobId) : undefined;
    let state: BackupRowState;
    let error: string | null = null;
    let retryJobId: string | null = null;
    if (j.status === "DONE") {
      if (!copy) state = "done";
      else if (copy.status === "DONE") state = "copied";
      else if (copy.status === "FAILED") {
        state = "copy_failed";
        error = copy.lastError;
        retryJobId = copy.id;
      } else if (copy.status === "RETRYING") {
        state = "copy_retrying";
        error = copy.lastError;
      } else state = "copying";
    } else if (j.status === "FAILED") {
      state = "failed";
      error = j.lastError;
      retryJobId = j.id;
    } else if (j.status === "RETRYING") {
      state = "retrying";
      error = j.lastError;
    } else if (j.status === "RUNNING") state = "running";
    else state = j.runAt.getTime() > Date.now() ? "scheduled" : "running";
    return {
      id: j.id,
      at: (j.finishedAt ?? j.runAt).toISOString(),
      reason: BACKUP_REASONS[payload.reason ?? ""] ?? "Tự động",
      state,
      file: result?.file ? path.basename(result.file) : null,
      bytes: result?.bytes ?? null,
      error: error?.slice(0, 300) ?? null,
      retryJobId,
    };
  });
  const ext = s["backup.externalDir"];
  const [local, external, status] = await Promise.all([
    listBackups(dir),
    ext ? listBackups(ext) : Promise.resolve(null),
    backupStatus(branchId),
  ]);
  return {
    dir,
    settings: {
      externalDir: ext,
      keep: s["backup.keep"],
      afterShiftClose: s["backup.afterShiftClose"],
      cutoff: s["day.cutoff"],
    },
    localCount: local.length,
    localBytes: local.reduce((a, b) => a + b.bytes, 0),
    externalCount: external?.length ?? null,
    externalPresent: status.externalPresent,
    offsite: {
      on: status.offsite.on,
      lastOkAt: status.offsite.lastOkAt?.toISOString() ?? null,
      count: status.offsite.count,
    },
    // Trên VPS không cắm được ổ cứng ngoài nên ẩn phần này
    domain: shopOrigin() !== null,
    alerts: status.alerts,
    rows,
  };
}

export const backupSettingsSchema = z.object({
  externalDir: SETTINGS["backup.externalDir"].schema,
  keep: SETTINGS["backup.keep"].schema,
  afterShiftClose: SETTINGS["backup.afterShiftClose"].schema,
});

/** Lưu cài đặt sao lưu; thư mục ổ ngoài phải đang cắm, ghi được và khác thư mục trên máy chủ. */
export async function saveBackupSettings(actor: AuditActor, raw: unknown) {
  const input = backupSettingsSchema.parse(raw);
  if (input.externalDir) {
    const local = path.resolve(env().BACKUP_DIR);
    const ext = path.resolve(input.externalDir);
    if (ext === local || ext.startsWith(local + path.sep))
      throw badRequest("Thư mục ổ ngoài phải khác thư mục sao lưu trên máy chủ");
    try {
      await checkWritableDir(input.externalDir);
    } catch (e) {
      throw badRequest(e instanceof Error ? e.message : String(e));
    }
  }
  await updateSettings(actor, {
    "backup.externalDir": input.externalDir,
    "backup.keep": input.keep,
    "backup.afterShiftClose": input.afterShiftClose,
  });
}
