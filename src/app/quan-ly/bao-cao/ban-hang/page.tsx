import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { hasFull, P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { periodFromSearch } from "@/modules/reports/ops-shared";
import { SalesClient } from "./sales-client";

export const metadata: Metadata = { title: "Bán hàng theo kỳ" };

// Bán hàng theo kỳ (2.10.1) và tiền còn lại theo kênh (2.10.4), KE-HOACH 5.8. Mở ra là số của mọi chi nhánh.
export default async function SalesReportPage({
  searchParams,
}: PageProps<"/quan-ly/bao-cao/ban-hang">) {
  const { branches, view } = await branchPage(searchParams, "report", P.REPORT);
  const full = branches.filter((b) => hasFull(b.grants, P.REPORT));
  if (!full.length) redirect("/khong-co-quyen");
  return (
    <BranchScope view={view}>
      <SalesClient
        today={await today(full[0].branchId)}
        initial={periodFromSearch(await searchParams)}
      />
    </BranchScope>
  );
}
