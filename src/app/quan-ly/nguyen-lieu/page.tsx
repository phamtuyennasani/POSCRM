import { loadPage, type Query } from "@/components/inventory/server";
import { Materials } from "@/components/inventory/nguyen-lieu";
export const metadata = { title: "Nguyên liệu" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const { d } = await loadPage(searchParams, false, false);
  return <Materials d={d} />;
}
