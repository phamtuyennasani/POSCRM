import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { getSettings } from "@/modules/settings/settings";
import { stationsOverview } from "@/modules/system/printers";
import { printerState } from "@/modules/printing/reach";
import { StationsClient } from "./stations-client";

export const metadata: Metadata = { title: "Khu chế biến, máy in" };

export default async function StationsPage() {
  const me = await pageUserWith(P.MENU);
  const [{ printers, stations, categories, unassignedCount }, s] = await Promise.all([
    stationsOverview(me.branchId),
    getSettings(me.branchId),
  ]);
  return (
    <StationsClient
      canSettings={!!me.grants[P.SYSTEM]}
      printEnabled={s["kitchen.printEnabled"]}
      printVia={s["receipt.printVia"]}
      browserPaper={s["receipt.browserPaper"]}
      printers={printers.map((p) => ({
        id: p.id,
        name: p.name,
        via: p.via === "agent" ? "agent" : "server",
        agentId: p.agentId,
        windowsName: p.windowsName,
        host: p.host,
        port: p.port,
        paperWidth: p.paperWidth as 58 | 80,
        purposes: (p.purposes as string[]) ?? [],
        active: p.active,
        ...printerState(p),
        tested: p.lastStatus !== null,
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
