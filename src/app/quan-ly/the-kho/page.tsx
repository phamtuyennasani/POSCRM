import { BranchScope } from "@/components/admin/branch-scope";
import { loadPage, type Query } from "@/components/inventory/server";
import { StockCard } from "@/components/inventory/the-kho";
export const metadata = { title: "Thẻ kho, chứng từ" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, view } = await loadPage(searchParams, "list", { period: true });
  return (
    <BranchScope view={view}>
      <StockCard d={d} />
    </BranchScope>
  );
}
