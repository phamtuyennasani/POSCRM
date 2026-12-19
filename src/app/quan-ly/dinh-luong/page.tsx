import { loadPage, type Query } from "@/components/inventory/server";
import { Recipes } from "@/components/inventory/dinh-luong";
export const metadata = { title: "Định lượng, giá vốn" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d } = await loadPage(searchParams, false, false);
  return <Recipes d={d} />;
}
