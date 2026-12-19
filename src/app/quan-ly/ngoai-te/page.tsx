import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { exchangeDesk } from "@/modules/extensions/exchange";
import { Exchange } from "@/components/extensions/exchange";

export default async function Page() {
  const me = await pageUserWith(P.SYSTEM);
  return <Exchange {...await exchangeDesk(me.branchId)} />;
}
