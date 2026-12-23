import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { campaignsOf } from "@/modules/crm/reports";
import { BranchScope } from "@/components/admin/branch-scope";
import { Promotions } from "@/components/crm/promotions";
export const metadata = { title: "Khuyến mại" };
// Mở ra là chương trình của chi nhánh chính; chọn "Tất cả chi nhánh" thì một bảng chung, số liệu cộng lại
export default async function Page({ searchParams }: PageProps<"/quan-ly/khuyen-mai">) {
  const { branches, view } = await branchPage(searchParams, "list", P.CUSTOMER);
  return (
    <BranchScope view={view}>
      <Promotions data={await campaignsOf(branches.map((b) => b.branchId))} />
    </BranchScope>
  );
}
