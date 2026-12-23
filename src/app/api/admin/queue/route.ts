import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { mapLimit } from "@/lib/map-limit";
import { businessDayRange, businessDay } from "@/lib/business-day";
import { kitchenPrintSkipped } from "@/modules/printing/kitchen-print";
import { getSettings } from "@/modules/settings/settings";
import type { JobStatus } from "@/generated/prisma/client";

// Trang theo dõi hàng đợi (0.6.5): lọc theo loại và trạng thái. Xem gộp thì là việc của mọi chi nhánh đang xem.
export const GET = api({ permission: P.SYSTEM, total: true }, async ({ req, branches }) => {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type") || undefined;
  const status = (sp.get("status") || undefined) as JobStatus | undefined;
  const ids = branches.map((b) => b.branchId);
  const typeFilter = type ? (type.endsWith(".") ? { startsWith: type } : type) : undefined;
  const [jobs, pending, retrying, failed, done] = await Promise.all([
    prisma.outboxJob.findMany({
      where: {
        branchId: { in: ids },
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(status ? { status } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.outboxJob.count({
      where: { branchId: { in: ids }, status: { in: ["PENDING", "RUNNING", "WAITING", "SENT"] } },
    }),
    prisma.outboxJob.count({ where: { branchId: { in: ids }, status: "RETRYING" } }),
    prisma.outboxJob.count({
      where: { branchId: { in: ids }, status: { in: ["FAILED", "HELD"] } },
    }),
    // "Hôm nay" tính theo giờ cắt ngày của từng chi nhánh rồi mới cộng
    mapLimit(ids, async (branchId) => {
      const s = await getSettings(branchId);
      const today = businessDayRange(
        businessDay(new Date(), s["day.cutoff"], s["day.timezone"]),
        s["day.cutoff"],
        s["day.timezone"],
      );
      return prisma.outboxJob.count({
        where: { branchId, status: "DONE", finishedAt: { gte: today.start, lt: today.end } },
      });
    }),
  ]);
  const doneToday = done.reduce((a, b) => a + b, 0);
  return {
    counts: { pending, retrying, failed, doneToday },
    jobs: jobs.map((j) => ({
      id: j.id,
      branchId: j.branchId,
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
