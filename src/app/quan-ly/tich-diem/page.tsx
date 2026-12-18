import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { overview } from "@/modules/crm/reports";
import { Loyalty } from "@/components/crm/loyalty";
export const metadata = { title: "Tích điểm, hạng" };
export default async function Page() {
  const { branchId } = await pageUserWith(P.CUSTOMER);
  return <Loyalty data={await overview(branchId)} />;
}
