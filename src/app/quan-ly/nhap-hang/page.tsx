import { BranchScope } from "@/components/admin/branch-scope";
import { loadPage, type Query } from "@/components/inventory/server";
import { Purchases } from "@/components/inventory/nhap-hang";
export const metadata = { title: "Nhập hàng" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, view, query } = await loadPage(searchParams, "list");
  return (
    <BranchScope view={view}>
      <Purchases d={d} suggest={query.suggest === "1"} />
    </BranchScope>
  );
}
