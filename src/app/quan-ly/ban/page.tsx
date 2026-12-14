import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { listAreasAndTables } from "@/modules/tables/tables";
import { TablesClient } from "./tables-client";

export const metadata: Metadata = { title: "Khu vực, bàn" };

export default async function TablesPage() {
  const me = await pageUserWith(P.MENU);
  return <TablesClient {...await listAreasAndTables(me.branchId)} />;
}
