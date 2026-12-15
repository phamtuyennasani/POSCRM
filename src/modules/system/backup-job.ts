import "server-only";
import path from "node:path";
import { env } from "@/lib/env";
import { enqueue, registerJobHandler, PermanentJobError } from "@/modules/queue/queue";
import { getSettings } from "@/modules/settings/settings";
import { backupDatabase, pruneBackups, syncBackups } from "./backup-core";

// Sao lưu tự động (1B.7.1, KE-HOACH 5.10). Chạy qua hàng đợi để có trạng thái, tự thử lại và xem được lỗi.
// Bước 1 "backup": xuất cơ sở dữ liệu ra thư mục trên máy chủ, kiểm tra trọn vẹn, giữ đúng số bản.
// Bước 2 "backup.copy": chép ra ổ cứng ngoài. Tách riêng để ổ ngoài không cắm thì bản trên máy chủ
// vẫn còn, việc chép báo lỗi riêng và bấm "Chạy lại" sau khi cắm ổ là xong.

export const BACKUP_REASONS: Record<string, string> = {
  dem: "Hằng đêm",
  "ket-ca": "Kết ca",
  "thu-cong": "Thủ công",
  "truoc-khoi-phuc": "Trước khi khôi phục",
};

export interface BackupJobResult {
  file: string;
  dir: string;
  bytes: number;
  seconds: number;
  reason: string;
  removed: number;
  copyJobId: string | null;
}

export async function runBackup(
  branchId: string,
  opts: { reason: string; url?: string; localDir?: string; jobId?: string },
): Promise<BackupJobResult> {
  const url = opts.url ?? env().DATABASE_URL;
  const localDir = path.resolve(opts.localDir ?? env().BACKUP_DIR);
  const s = await getSettings(branchId);
  const r = await backupDatabase(url, localDir, opts.reason);
  const removed = await pruneBackups(localDir, s["backup.keep"]);
  const name = path.basename(r.file);
  let copyJobId: string | null = null;
  if (s["backup.externalDir"]) {
    const job = await enqueue({
      branchId,
      type: "backup.copy",
      payload: { file: name, localDir, backupJobId: opts.jobId ?? null },
      label: `Chép ra ổ cứng ngoài · ${BACKUP_REASONS[opts.reason] ?? opts.reason}`,
      dedupeKey: `backup:copy:${branchId}:${name}`,
      maxAttempts: 5,
    });
    copyJobId = job.id;
  }
  return {
    file: name,
    dir: localDir,
    bytes: r.bytes,
    seconds: r.seconds,
    reason: opts.reason,
    removed: removed.length,
    copyJobId,
  };
}

export async function runBackupCopy(branchId: string, opts: { localDir?: string }) {
  const s = await getSettings(branchId);
  const ext = s["backup.externalDir"];
  if (!ext) throw new PermanentJobError("Chưa khai báo thư mục trên ổ cứng ngoài");
  const localDir = path.resolve(opts.localDir ?? env().BACKUP_DIR);
  const r = await syncBackups(localDir, ext, s["backup.keep"]);
  return { dir: ext, copied: r.copied.length, removed: r.removed.length };
}

registerJobHandler("backup", async (job) => {
  const payload = (job.payload ?? {}) as { reason?: string };
  return runBackup(job.branchId, { reason: payload.reason ?? "tu-dong", jobId: job.id });
});

registerJobHandler("backup.copy", async (job) => {
  const payload = (job.payload ?? {}) as { localDir?: string };
  return runBackupCopy(job.branchId, { localDir: payload.localDir });
});
