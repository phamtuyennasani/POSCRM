import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { overview } from "@/modules/crm/reports";
import { Customers } from "@/components/crm/customers";
export const metadata = { title: "Khách hàng" };
export default async function Page() {
  const me = await pageUserWith(P.CUSTOMER);
  return <Customers data={await overview(me.branchId)} />;
}
