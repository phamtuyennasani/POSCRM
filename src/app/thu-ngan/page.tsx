import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { ApprovalProvider } from "@/components/auth/approval";
import { IdleLock } from "@/components/auth/idle-lock";
import { PosApp } from "@/components/pos/pos-app";
import { getCatalog } from "@/modules/menu/catalog";
import { getFloor } from "@/modules/orders/queries";
import { getPosSetup } from "@/modules/orders/pos-setup";
import { getSetting } from "@/modules/settings/settings";

export const metadata: Metadata = { title: "Thu ngân" };

// Màn thu ngân (1A.5): dựng sẵn thực đơn, sơ đồ bàn; sau đó mọi thao tác đi qua API.
export default async function PosPage() {
  const me = await pageUserWith(P.ORDER);
  const [catalog, floor, setup, idle] = await Promise.all([
    getCatalog(me.branchId),
    getFloor(me.branchId),
    getPosSetup(me.branchId),
    getSetting(me.branchId, "auth.idleLockMinutes"),
  ]);
  return (
    <ApprovalProvider>
      <IdleLock minutes={idle} />
      <PosApp
        me={{ id: me.userId, name: me.displayName, roleName: me.roleName, grants: me.grants }}
        catalog={catalog}
        floor={floor}
        setup={setup}
      />
    </ApprovalProvider>
  );
}
