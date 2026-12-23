import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { listTemplates } from "@/modules/printing/template-service";
import { listPrintersAndStations } from "@/modules/system/printers";
import { getSettings } from "@/modules/settings/settings";
import { TemplatesClient } from "./templates-client";

export const metadata: Metadata = { title: "Mẫu in" };

// Mẫu in là của riêng từng chi nhánh: luôn chọn một nơi, không xem gộp.
export default async function PrintTemplatesPage({ searchParams }: PageProps<"/quan-ly/mau-in">) {
  const { me, view } = await branchPage(searchParams, "single", P.MENU);
  const [templates, { printers }, s] = await Promise.all([
    listTemplates(me.branchId),
    listPrintersAndStations(me.branchId),
    getSettings(me.branchId),
  ]);
  return (
    <BranchScope view={view}>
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
    </BranchScope>
  );
}
