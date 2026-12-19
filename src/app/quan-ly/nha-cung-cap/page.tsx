import { loadPage, type Query } from "@/components/inventory/server";
import { Suppliers } from "@/components/inventory/nha-cung-cap";
export const metadata = { title: "Nhà cung cấp" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d } = await loadPage(searchParams, false, false);
  return <Suppliers d={d} />;
}
