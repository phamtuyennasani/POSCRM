import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { retryJob } from "@/modules/queue/queue";
import { writeAudit } from "@/modules/audit/audit";
import { prisma } from "@/lib/db";
import { kitchenPrintBlock } from "@/modules/printing/kitchen-print";
import { notFound, ruleViolation } from "@/lib/errors";

export const POST = api<{ id: string }>(
  { permission: P.SYSTEM },
  async ({ actor, params, user }) => {
    const job = await prisma.outboxJob.findFirst({
      where: { id: params.id, branchId: user.branchId },
    });
    if (!job) throw notFound("Không tìm thấy việc");
    if (["RUNNING", "WAITING", "SENT"].includes(job.status))
      throw ruleViolation("Việc này đang chạy, chờ xong rồi mới chạy lại được");
    const blocked = await kitchenPrintBlock(job);
    if (blocked) throw ruleViolation(blocked);
    await retryJob(job.id);
    await writeAudit(prisma, actor, {
      action: "queue.retry",
      entityType: "outbox_job",
      entityId: job.id,
      entityLabel: job.label ?? job.type,
      before: { trang_thai: job.status, so_lan: job.attempts },
    });
    return { ok: true };
  },
);
