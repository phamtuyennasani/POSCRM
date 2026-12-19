import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { serviceDesk } from "@/modules/extensions/service";
import { ServiceDesk } from "@/components/extensions/service";
import { hasFull } from "@/modules/auth/permissions";
export default async function Page() {
  const me = await pageUserWith(P.MENU);
  return <ServiceDesk {...await serviceDesk(me.branchId, hasFull(me.grants, P.REPORT))} />;
}
