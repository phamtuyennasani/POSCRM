import { loadPage, type Query } from "@/components/inventory/server";
import { Counts } from "@/components/inventory/kiem-kho";
export const metadata = { title: "Kiểm kho" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d } = await loadPage(searchParams, false, false);
  return <Counts d={d} />;
}
