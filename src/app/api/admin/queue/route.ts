import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { businessDayRange, businessDay } from "@/lib/business-day";
import { kitchenPrintSkipped } from "@/modules/printing/kitchen-print";
import { getSettings } from "@/modules/settings/settings";
import type { JobStatus } from "@/generated/prisma/client";

// Trang theo dõi hàng đợi (0.6.5): lọc theo loại và trạng thái.
export const GET = api({ permission: P.SYSTEM }, async ({ req, user }) => {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type") || undefined;
  const status = (sp.get("status") || undefined) as JobStatus | undefined;
  const s = await getSettings(user.branchId);
  const today = businessDayRange(
    businessDay(new Date(), s["day.cutoff"], s["day.timezone"]),
    s["day.cutoff"],
    s["day.timezone"],
  );
  const typeFilter = type ? (type.endsWith(".") ? { startsWith: type } : type) : undefined;
  const [jobs, pending, retrying, failed, doneToday] = await Promise.all([
    prisma.outboxJob.findMany({
      where: {
        branchId: user.branchId,
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(status ? { status } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.outboxJob.count({
      where: { branchId: user.branchId, status: { in: ["PENDING", "RUNNING", "WAITING", "SENT"] } },
    }),
    prisma.outboxJob.count({ where: { branchId: user.branchId, status: "RETRYING" } }),
    prisma.outboxJob.count({
      where: { branchId: user.branchId, status: { in: ["FAILED", "HELD"] } },
    }),
    prisma.outboxJob.count({
      where: {
        branchId: user.branchId,
        status: "DONE",
        finishedAt: { gte: today.start, lt: today.end },
      },
    }),
  ]);
  return {
    counts: { pending, retrying, failed, doneToday },
    jobs: jobs.map((j) => ({
      id: j.id,
      type: j.type,
      label: j.label,
      status: j.status,
      attempts: j.attempts,
      maxAttempts: j.maxAttempts,
      skipped: kitchenPrintSkipped(j),
      lastError: j.lastError,
      createdAt: j.createdAt,
      runAt: j.runAt,
      finishedAt: j.finishedAt,
    })),
  };
});
