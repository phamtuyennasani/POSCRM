import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { env } from "@/lib/env";
import { listBackups } from "@/modules/system/backup-core";
import { enqueue } from "@/modules/queue/queue";
import { writeAudit } from "@/modules/audit/audit";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import path from "node:path";

export const GET = api({ permission: P.SYSTEM }, async () => ({
  dir: path.resolve(env().BACKUP_DIR),
  backups: (await listBackups(env().BACKUP_DIR)).slice(0, 50),
}));

export const POST = api({ permission: P.SYSTEM }, async ({ user, actor }) => {
  const job = await enqueue({
    branchId: user.branchId,
    type: "backup",
    payload: { reason: "thu-cong" },
    label: `Sao lưu thủ công · ${user.displayName}`,
    dedupeKey: `backup:manual:${newId()}`,
    maxAttempts: 3,
  });
  await writeAudit(prisma, actor, {
    action: "backup.run",
    entityType: "outbox_job",
    entityId: job.id,
    entityLabel: "Sao lưu thủ công",
  });
  return { jobId: job.id };
});
