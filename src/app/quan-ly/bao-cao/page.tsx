import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { ReportsClient } from "./reports-client";

export const metadata: Metadata = { title: "Báo cáo" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Báo cáo cuối ngày (1B.5.3) và báo cáo ca (1B.5.2). Mở ra là số của mọi chi nhánh cộng lại; báo cáo ca thì luôn
// là một ca của một chi nhánh.
export default async function ReportsPage({ searchParams }: PageProps<"/quan-ly/bao-cao">) {
  const { me, branches, view } = await branchPage(searchParams, "report", P.REPORT);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const day = one(sp.ngay);
  const shiftId = one(sp.ca);
  // Liên kết mở thẳng một ca: tìm ca đó thuộc chi nhánh nào trong các nơi đang xem
  const shift =
    shiftId && shiftId.length === 26
      ? await prisma.shift.findFirst({
          where: { id: shiftId, branchId: { in: branches.map((b) => b.branchId) } },
          select: { id: true, branchId: true },
        })
      : null;
  return (
    <BranchScope view={view}>
      <ReportsClient
        canDay={branches.some((b) => b.grants[P.REPORT] === "ALL")}
        today={await today(me.branchId)}
        initial={{
          tab: one(sp.tab) === "ca" || shiftId ? "shift" : "day",
          day: day && DAY.test(day) ? day : null,
          shift,
        }}
      />
    </BranchScope>
  );
}
