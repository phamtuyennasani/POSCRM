import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { salaries } from "@/modules/staff/service";
import { currentDay } from "@/modules/inventory/ledger";
import { Payroll } from "@/components/staff/payroll";
// Kỳ lương, tạm tính, chốt và trả lương là việc của từng chi nhánh, mở ra là chi nhánh chính.
export default function Page({ searchParams }: PageProps<"/quan-ly/bang-luong">) {
  return oneBranch(searchParams, P.PAYROLL, async (u) => (
    <Payroll d={await salaries(u.branchId, u.grants)} today={await currentDay(u.branchId)} />
  ));
}
