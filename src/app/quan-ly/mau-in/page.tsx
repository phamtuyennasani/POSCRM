import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { listTemplates } from "@/modules/printing/template-service";
import { listPrintersAndStations } from "@/modules/system/printers";
import { getSettings } from "@/modules/settings/settings";
import { TemplatesClient } from "./templates-client";

export const metadata: Metadata = { title: "Mẫu in" };

export default async function PrintTemplatesPage() {
  const me = await pageUserWith(P.MENU);
  const [templates, { printers }, s] = await Promise.all([
    listTemplates(me.branchId),
    listPrintersAndStations(me.branchId),
    getSettings(me.branchId),
  ]);
  return (
    <TemplatesClient
      templates={templates}
      printers={printers
        .filter((p) => p.active)
        .map((p) => ({
          id: p.id,
          name: p.name,
          paperWidth: (p.paperWidth === 58 ? 58 : 80) as 58 | 80,
          purposes: (p.purposes as string[]) ?? [],
        }))}
      browserPrint={s["receipt.printVia"] === "browser"}
      taxMethod={s["tax.method"]}
      hasLogo={!!s["store.logo"]}
    />
  );
}
