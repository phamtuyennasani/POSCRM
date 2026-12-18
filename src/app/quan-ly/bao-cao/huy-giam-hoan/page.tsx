import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageUserWith } from "@/server/auth";
import { hasFull, P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { periodFromSearch } from "@/modules/reports/ops-shared";
import { LossClient } from "./loss-client";

export const metadata: Metadata = { title: "Hủy món, giảm giá, hoàn tiền" };

// Hủy món, giảm giá, hoàn tiền theo kỳ (2.10.2), KE-HOACH 5.8.
export default async function LossReportPage({
  searchParams,
}: PageProps<"/quan-ly/bao-cao/huy-giam-hoan">) {
  const me = await pageUserWith(P.REPORT);
  if (!hasFull(me.grants, P.REPORT)) redirect("/khong-co-quyen");
  return (
    <LossClient today={await today(me.branchId)} initial={periodFromSearch(await searchParams)} />
  );
}
