import type { Metadata } from "next";
import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import type { SessionUser } from "@/modules/auth/session";
import { getSettings } from "@/modules/settings/settings";
import { stationsOverview } from "@/modules/system/printers";
import { printerState } from "@/modules/printing/reach";
import { StationsClient } from "./stations-client";

export const metadata: Metadata = { title: "Khu chế biến, máy in" };

async function load(me: SessionUser) {
  const [{ printers, stations, categories, unassignedCount }, s] = await Promise.all([
    stationsOverview(me.branchId),
    getSettings(me.branchId),
  ]);
  return {
    canSettings: !!me.grants[P.SYSTEM],
    printEnabled: s["kitchen.printEnabled"],
    printVia: s["receipt.printVia"],
    browserPaper: s["receipt.browserPaper"],
    printers: printers.map((p) => ({
      id: p.id,
      name: p.name,
      via: p.via === "agent" ? ("agent" as const) : ("server" as const),
      agentId: p.agentId,
      windowsName: p.windowsName,
      host: p.host,
      port: p.port,
      paperWidth: p.paperWidth as 58 | 80,
      purposes: (p.purposes as string[]) ?? [],
      active: p.active,
      ...printerState(p),
      tested: p.lastStatus !== null,
    })),
    stations: stations.map((s) => ({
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
    })),
    categories,
    unassignedCount,
  };
}

// Mỗi chi nhánh có khu chế biến, máy in và trạm in riêng, mở ra là chi nhánh chính.
export default function StationsPage({ searchParams }: PageProps<"/quan-ly/khu-che-bien">) {
  return oneBranch(searchParams, P.MENU, async (u) => <StationsClient {...await load(u)} />);
}
