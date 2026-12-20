import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { getSetting } from "@/modules/settings/settings";
import { stationsOverview } from "@/modules/system/printers";
import { StationsClient } from "./stations-client";

export const metadata: Metadata = { title: "Khu chế biến, máy in" };

export default async function StationsPage() {
  const me = await pageUserWith(P.MENU);
  const [{ printers, stations, categories, unassignedCount }, printEnabled] = await Promise.all([
    stationsOverview(me.branchId),
    getSetting(me.branchId, "kitchen.printEnabled"),
  ]);
  return (
    <StationsClient
      canSettings={!!me.grants[P.SYSTEM]}
      printEnabled={printEnabled}
      printers={printers.map((p) => ({
        id: p.id,
        name: p.name,
        host: p.host,
        port: p.port,
        paperWidth: p.paperWidth as 58 | 80,
        purposes: (p.purposes as string[]) ?? [],
        active: p.active,
        lastStatus: p.lastStatus,
        lastError: p.lastError,
      }))}
      stations={stations.map((s) => ({
        id: s.id,
        name: s.name,
        printerId: s.printerId,
        backupPrinterId: s.backupPrinterId,
        sortOrder: s.sortOrder,
        active: s.active,
        copies: s.copies,
        oneItemPerTicket: s.oneItemPerTicket,
        categoryIds: s.categoryIds,
        productCount: s.productCount,
        directProductCount: s.directProductCount,
      }))}
      categories={categories}
      unassignedCount={unassignedCount}
    />
  );
}
