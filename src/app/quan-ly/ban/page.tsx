import type { Metadata } from "next";
import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { listAreasAndTables } from "@/modules/tables/tables";
import { TablesClient } from "./tables-client";

export const metadata: Metadata = { title: "Khu vực, bàn" };

// Mỗi chi nhánh có khu vực và số bàn riêng, mở ra là chi nhánh chính.
export default function TablesPage({ searchParams }: PageProps<"/quan-ly/ban">) {
  return oneBranch(searchParams, P.MENU, async (u) => (
    <TablesClient {...await listAreasAndTables(u.branchId)} />
  ));
}
