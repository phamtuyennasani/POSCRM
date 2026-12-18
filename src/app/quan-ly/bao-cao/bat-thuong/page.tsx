import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageUserWith } from "@/server/auth";
import { hasFull, P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { periodFromSearch } from "@/modules/reports/ops-shared";
import { AnomalyClient } from "./anomaly-client";

export const metadata: Metadata = { title: "Dấu hiệu bất thường" };

// Dấu hiệu bất thường (2.10.3, cải tiến #6), KE-HOACH 5.8.
export default async function AnomalyPage({
  searchParams,
}: PageProps<"/quan-ly/bao-cao/bat-thuong">) {
  const me = await pageUserWith(P.REPORT);
  if (!hasFull(me.grants, P.REPORT)) redirect("/khong-co-quyen");
  return (
    <AnomalyClient
      today={await today(me.branchId)}
      initial={periodFromSearch(await searchParams)}
      canSettings={!!me.grants[P.SYSTEM]}
    />
  );
}
