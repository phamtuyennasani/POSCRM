import "server-only";
import { env } from "@/lib/env";
import { registerJobHandler } from "@/modules/queue/queue";
import { backupDatabase, pruneBackups } from "./backup-core";

// Việc nền "backup": chạy qua hàng đợi để có trạng thái, tự thử lại và xem được lỗi.
registerJobHandler("backup", async (job) => {
  const payload = (job.payload ?? {}) as { reason?: string; keep?: number };
  const result = await backupDatabase(
    env().DATABASE_URL,
    env().BACKUP_DIR,
    payload.reason ?? "tu-dong",
  );
  const removed = await pruneBackups(env().BACKUP_DIR, payload.keep ?? 30);
  return { ...result, removed: removed.length };
});
