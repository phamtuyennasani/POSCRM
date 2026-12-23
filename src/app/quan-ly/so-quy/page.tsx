import { BranchScope } from "@/components/admin/branch-scope";
import { loadPage, type Query } from "@/components/inventory/server";
import { CashBook } from "@/components/inventory/so-quy";
export const metadata = { title: "Sổ quỹ" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, view } = await loadPage(searchParams, "report", { finance: true, period: true });
  const { today, from, to, access, pending, places, funds, entries } = d;
  return (
    <BranchScope view={view}>
      <CashBook d={{ today, from, to, access, pending, places, funds, entries }} />
    </BranchScope>
  );
}
