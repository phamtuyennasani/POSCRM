import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { getSetting } from "@/modules/settings/settings";
import { IdleLock } from "@/components/auth/idle-lock";
import { KitchenScreen } from "@/components/kitchen/kitchen-screen";

export default async function KitchenLayout({ children }: LayoutProps<"/bep">) {
  const user = await pageUserWith(P.KITCHEN, "other");
  const enabled = await getSetting(user.branchId, "kitchen.screenEnabled");
  return (
    <>
      <IdleLock minutes={0} />
      <KitchenScreen
        enabled={enabled}
        canManage={!!user.grants[P.SYSTEM]}
        canOrder={!!user.grants[P.ORDER]}
      >
        {enabled ? children : null}
      </KitchenScreen>
    </>
  );
}
