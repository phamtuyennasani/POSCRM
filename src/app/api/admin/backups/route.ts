import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { enqueue } from "@/modules/queue/queue";
import { writeAudit } from "@/modules/audit/audit";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import {
  backupOverview,
  backupOverviewOf,
  backupSettingsSchema,
  saveBackupSettings,
} from "@/modules/system/backup-admin";

export const GET = api({ permission: P.SYSTEM, total: true }, async ({ user, branches }) =>
  branches.length > 1
    ? backupOverviewOf(branches.map((b) => b.branchId))
    : backupOverview(user.branchId),
);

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

export const PATCH = api({ permission: P.SYSTEM }, async ({ req, user, actor }) => {
  await saveBackupSettings(actor, await readJson(req, backupSettingsSchema));
  return backupOverview(user.branchId);
});
