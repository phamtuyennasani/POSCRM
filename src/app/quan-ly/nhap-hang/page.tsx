import { loadPage, type Query } from "@/components/inventory/server";
import { Purchases } from "@/components/inventory/nhap-hang";
export const metadata = { title: "Nhập hàng" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d, query } = await loadPage(searchParams, false, false);
  return <Purchases d={d} suggest={query.suggest === "1"} />;
}
