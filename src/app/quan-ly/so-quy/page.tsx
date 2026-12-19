import { loadPage, type Query } from "@/components/inventory/server";
import { CashBook } from "@/components/inventory/so-quy";
export const metadata = { title: "Sổ quỹ" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d } = await loadPage(searchParams, true, true);
  return <CashBook d={d} />;
}
