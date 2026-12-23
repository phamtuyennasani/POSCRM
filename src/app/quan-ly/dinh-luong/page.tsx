import { BranchScope } from "@/components/admin/branch-scope";
import { loadPage, type Query } from "@/components/inventory/server";
import { Recipes } from "@/components/inventory/dinh-luong";
export const metadata = { title: "Định lượng, giá vốn" };
// Định lượng gắn với thực đơn và kho của một chi nhánh, nên trang này luôn chọn sẵn một chi nhánh
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, view } = await loadPage(searchParams, "single");
  return (
    <BranchScope view={view}>
      <Recipes d={d} />
    </BranchScope>
  );
}
