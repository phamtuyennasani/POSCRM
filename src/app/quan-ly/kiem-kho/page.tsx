import { BranchScope } from "@/components/admin/branch-scope";
import { loadPage, type Query } from "@/components/inventory/server";
import { Counts } from "@/components/inventory/kiem-kho";
export const metadata = { title: "Kiểm kho" };
// Phiếu kiểm là của một kho, nên trang này luôn chọn sẵn một chi nhánh
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, view } = await loadPage(searchParams, "single");
  return (
    <BranchScope view={view}>
      <Counts d={d} />
    </BranchScope>
  );
}
