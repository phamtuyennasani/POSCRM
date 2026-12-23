import { BranchScope } from "@/components/admin/branch-scope";
import { mapLimit } from "@/lib/map-limit";
import { loadPage, type Query } from "@/components/inventory/server";
import { Income } from "@/components/inventory/lai-lo";
import { financials, mergeFinancials } from "@/modules/inventory/reports";
export const metadata = { title: "Lãi lỗ" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, parts, view, query } = await loadPage(searchParams, "report", {
    finance: true,
    period: true,
  });
  const { today, from, to, access, pending } = d;
  // Mỗi chi nhánh tính lãi lỗ riêng theo sổ của nơi đó rồi mới cộng lại
  const profit = mergeFinancials(
    await mapLimit(parts, async (p) => ({
      branchId: p.branchId,
      data: await financials(p.branchId, p.data),
    })),
  );
  return (
    <BranchScope view={view}>
      <Income
        period={query.period === "1" ? 1 : query.period === "2" ? 2 : 0}
        d={{ today, from, to, access, pending }}
        p={profit}
      />
    </BranchScope>
  );
}
