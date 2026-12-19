import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { labelDesk } from "@/modules/extensions/labels";
import { Labels } from "@/components/extensions/labels";

export default async function Page() {
  const me = await pageUserWith(P.MENU);
  return <Labels {...await labelDesk(me.branchId)} />;
}
