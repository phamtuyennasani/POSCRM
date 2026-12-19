import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { translations } from "@/modules/extensions/translations";
import { Translations } from "@/components/extensions/translations";

export default async function Page() {
  const me = await pageUserWith(P.MENU);
  return <Translations {...await translations(me.branchId)} />;
}
