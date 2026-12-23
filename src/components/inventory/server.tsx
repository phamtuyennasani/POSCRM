import { redirect } from "next/navigation";
import { mapLimit } from "@/lib/map-limit";
import { branchPage, type PageKind } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { accessFor } from "@/modules/inventory/access";
import { mergeOverviews, overview, rangeSchema } from "@/modules/inventory/reports";
import { addDays } from "@/modules/reports/shared";
export type Query = Promise<Record<string, string | string[] | undefined>>;
/**
 * Số liệu kho, quỹ của một trang, ghép các chi nhánh đang xem. `parts` giữ số của từng nơi cho trang Lãi lỗ tính
 * riêng từng nơi rồi mới cộng. `finance` là trang chỉ người xem được tiền, `period` là trang có chọn kỳ.
 */
export async function loadPage(
  params: Query,
  kind: PageKind,
  { finance = false, period = false }: { finance?: boolean; period?: boolean } = {},
) {
  const { branches, view } = await branchPage(params, kind, P.INVENTORY);
  const users = branches
    .map((user) => ({ user, access: accessFor(user.grants) }))
    .filter((u) => !finance || u.access.finance);
  if (!users.length) redirect("/khong-co-quyen");
  const query = await params;
  const r = rangeSchema.safeParse(query);
  const selected =
    period && r.success && r.data.to >= r.data.from && r.data.to <= addDays(r.data.from, 365)
      ? r.data
      : undefined;
  const parts = await mapLimit(users, async ({ user, access }) => ({
    branchId: user.branchId,
    data: await overview(user.branchId, access, selected),
  }));
  return { d: mergeOverviews(parts), parts, view, query };
}
