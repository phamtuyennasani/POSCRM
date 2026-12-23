import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { hasFull, P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { periodFromSearch } from "@/modules/reports/ops-shared";
import { AnomalyClient } from "./anomaly-client";

export const metadata: Metadata = { title: "Dấu hiệu bất thường" };

// Dấu hiệu bất thường (2.10.3, cải tiến #6), KE-HOACH 5.8. Mở ra là sự việc của mọi chi nhánh.
export default async function AnomalyPage({
  searchParams,
}: PageProps<"/quan-ly/bao-cao/bat-thuong">) {
  const { branches, view } = await branchPage(searchParams, "report", P.REPORT);
  const full = branches.filter((b) => hasFull(b.grants, P.REPORT));
  if (!full.length) redirect("/khong-co-quyen");
  return (
    <BranchScope view={view}>
      <AnomalyClient
        today={await today(full[0].branchId)}
        initial={periodFromSearch(await searchParams)}
        canSettings={full.some((b) => b.grants[P.SYSTEM])}
      />
    </BranchScope>
  );
}
