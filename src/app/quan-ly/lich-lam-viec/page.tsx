import { StaffPage } from "@/components/staff/server";
import type { Query } from "@/components/inventory/server";
export default function Page({ searchParams }: { searchParams: Query }) {
  return <StaffPage time={false} query={searchParams} />;
}
