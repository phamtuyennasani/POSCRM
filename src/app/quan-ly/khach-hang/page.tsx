import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { overview } from "@/modules/crm/reports";
import { BranchScope } from "@/components/admin/branch-scope";
import { Customers } from "@/components/crm/customers";
export const metadata = { title: "Khách hàng" };
// Mở ra là khách của chi nhánh chính; chọn "Tất cả chi nhánh" thì một danh sách chung (quyết định 151)
export default async function Page({ searchParams }: PageProps<"/quan-ly/khach-hang">) {
  const { branches, view } = await branchPage(searchParams, "list", P.CUSTOMER);
  const [first, ...rest] = branches.map((b) => b.branchId);
  return (
    <BranchScope view={view}>
      <Customers data={await overview(first, rest)} />
    </BranchScope>
  );
}
