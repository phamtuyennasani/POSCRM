import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { campaigns } from "@/modules/crm/reports";
import { Promotions } from "@/components/crm/promotions";
export const metadata = { title: "Khuyến mại" };
export default async function Page() {
  const { branchId } = await pageUserWith(P.CUSTOMER);
  return <Promotions data={await campaigns(branchId)} />;
}
