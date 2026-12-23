import { BranchScope } from "@/components/admin/branch-scope";
import { loadPage, type Query } from "@/components/inventory/server";
import { Suppliers } from "@/components/inventory/nha-cung-cap";
export const metadata = { title: "Nhà cung cấp" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, view } = await loadPage(searchParams, "list");
  return (
    <BranchScope view={view}>
      <Suppliers d={d} />
    </BranchScope>
  );
}
