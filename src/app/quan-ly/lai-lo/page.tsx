import { loadPage, type Query } from "@/components/inventory/server";
import { Income } from "@/components/inventory/lai-lo";
import { financials } from "@/modules/inventory/reports";
export const metadata = { title: "Lãi lỗ" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, branchId, query } = await loadPage(searchParams, true, true);
  return (
    <Income
      period={query.period === "1" ? 1 : query.period === "2" ? 2 : 0}
      d={d}
      p={await financials(branchId, d)}
    />
  );
}
