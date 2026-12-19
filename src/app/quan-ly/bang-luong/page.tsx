import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { salaries } from "@/modules/staff/service";
import { currentDay } from "@/modules/inventory/ledger";
import { Payroll } from "@/components/staff/payroll";
export default async function Page() {
  const u = await pageUserWith(P.PAYROLL);
  return <Payroll d={await salaries(u.branchId, u.grants)} today={await currentDay(u.branchId)} />;
}
