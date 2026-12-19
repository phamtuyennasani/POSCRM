import { redirect } from "next/navigation";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { accessFor } from "@/modules/inventory/access";
import { overview, rangeSchema } from "@/modules/inventory/reports";
import { addDays } from "@/modules/reports/shared";
export type Query = Promise<Record<string, string | string[] | undefined>>;
export async function loadPage(params: Query, finance = false, period = false) {
  const user = await pageUserWith(P.INVENTORY);
  const access = accessFor(user.grants);
  if (finance && !access.finance) redirect("/khong-co-quyen");
  const query = await params;
  const r = rangeSchema.safeParse(query);
  const selected =
    period && r.success && r.data.to >= r.data.from && r.data.to <= addDays(r.data.from, 365)
      ? r.data
      : undefined;
  return { d: await overview(user.branchId, access, selected), branchId: user.branchId, query };
}
