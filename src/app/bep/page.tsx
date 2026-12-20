import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { getSetting } from "@/modules/settings/settings";
import { KitchenApp } from "@/components/kitchen/kitchen-app";

export const metadata: Metadata = { title: "Màn hình bếp" };

// Màn hình bếp (2.3): người có quyền cập nhật trạng thái món (Bếp, Chủ quán).
// Không tự khóa như màn thu ngân (KE-HOACH 5.2 "Quy tắc màn hình bếp").
export default async function KitchenPage() {
  const me = await pageUserWith(P.KITCHEN, "other");
  const printEnabled = await getSetting(me.branchId, "kitchen.printEnabled");
  return (
    <KitchenApp
      printEnabled={printEnabled}
      me={{
        name: me.displayName,
        roleName: me.roleName,
        branchName: me.branchName,
        branchId: me.branchId,
      }}
    />
  );
}
