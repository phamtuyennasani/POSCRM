import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { shopDesk } from "@/modules/extensions/shop";
import { ShopDesk } from "@/components/extensions/shop";

export default async function Page() {
  const me = await pageUserWith(P.SYSTEM);
  return <ShopDesk {...await shopDesk(me.branchId)} />;
}
