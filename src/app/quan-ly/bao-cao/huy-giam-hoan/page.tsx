import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { hasFull, P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { periodFromSearch } from "@/modules/reports/ops-shared";
import { LossClient } from "./loss-client";

export const metadata: Metadata = { title: "Hủy món, giảm giá, hoàn tiền" };

// Hủy món, giảm giá, hoàn tiền theo kỳ (2.10.2), KE-HOACH 5.8. Mở ra là số của mọi chi nhánh.
export default async function LossReportPage({
  searchParams,
}: PageProps<"/quan-ly/bao-cao/huy-giam-hoan">) {
  const { branches, view } = await branchPage(searchParams, "report", P.REPORT);
  const full = branches.filter((b) => hasFull(b.grants, P.REPORT));
  if (!full.length) redirect("/khong-co-quyen");
  return (
    <BranchScope view={view}>
      <LossClient
        today={await today(full[0].branchId)}
        initial={periodFromSearch(await searchParams)}
      />
    </BranchScope>
  );
}
