import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { getSettings } from "@/modules/settings/settings";
import { SettingsClient } from "./settings-client";

export const metadata: Metadata = { title: "Cài đặt chung" };

// Cài đặt là của riêng từng chi nhánh: luôn chọn một nơi, không xem gộp.
export default async function SettingsPage({ searchParams }: PageProps<"/quan-ly/cai-dat">) {
  const { me, view } = await branchPage(searchParams, "single", P.SYSTEM);
  const { tab } = await searchParams;
  return (
    <BranchScope view={view}>
      <SettingsClient
        initial={await getSettings(me.branchId)}
        tab={typeof tab === "string" ? tab : undefined}
      />
    </BranchScope>
  );
}
