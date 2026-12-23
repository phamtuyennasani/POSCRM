import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { overview } from "@/modules/crm/reports";
import { BranchScope } from "@/components/admin/branch-scope";
import { Loyalty } from "@/components/crm/loyalty";
export const metadata = { title: "Tích điểm, hạng" };
// Quy tắc điểm và hạng thành viên là của riêng từng chi nhánh, nên trang luôn chọn một nơi
export default async function Page({ searchParams }: PageProps<"/quan-ly/tich-diem">) {
  const { me, view } = await branchPage(searchParams, "single", P.CUSTOMER);
  return (
    <BranchScope view={view}>
      <Loyalty data={await overview(me.branchId)} />
    </BranchScope>
  );
}
