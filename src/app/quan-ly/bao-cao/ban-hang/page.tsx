import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageUserWith } from "@/server/auth";
import { hasFull, P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { periodFromSearch } from "@/modules/reports/ops-shared";
import { SalesClient } from "./sales-client";

export const metadata: Metadata = { title: "Bán hàng theo kỳ" };

// Bán hàng theo kỳ (2.10.1) và tiền còn lại theo kênh (2.10.4), KE-HOACH 5.8.
export default async function SalesReportPage({
  searchParams,
}: PageProps<"/quan-ly/bao-cao/ban-hang">) {
  const me = await pageUserWith(P.REPORT);
  if (!hasFull(me.grants, P.REPORT)) redirect("/khong-co-quyen");
  return (
    <SalesClient today={await today(me.branchId)} initial={periodFromSearch(await searchParams)} />
  );
}
