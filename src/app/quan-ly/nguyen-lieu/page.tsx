import { BranchScope } from "@/components/admin/branch-scope";
import { loadPage, type Query } from "@/components/inventory/server";
import { Materials } from "@/components/inventory/nguyen-lieu";
export const metadata = { title: "Nguyên liệu" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, view } = await loadPage(searchParams, "list");
  return (
    <BranchScope view={view}>
      <Materials d={d} />
    </BranchScope>
  );
}
