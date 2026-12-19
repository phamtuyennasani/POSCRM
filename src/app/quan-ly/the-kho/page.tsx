import { loadPage, type Query } from "@/components/inventory/server";
import { StockCard } from "@/components/inventory/the-kho";
export const metadata = { title: "Thẻ kho, chứng từ" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d } = await loadPage(searchParams, false, true);
  return <StockCard d={d} />;
}
