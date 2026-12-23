import "server-only";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { openingView, type BranchView, type PageKind } from "@/lib/branch-scope";
import { BranchScope } from "@/components/admin/branch-scope";
import { manageBranchesAs } from "@/modules/auth/managed-branch";
import type { SessionUser } from "@/modules/auth/session";
import { ownedBranches } from "@/modules/extensions/branches";
import { pageUser } from "./auth";

export type { PageKind };

type Search = Promise<Record<string, string | string[] | undefined>>;

/**
 * Người dùng và phạm vi chi nhánh của một trang Quản lý, đọc từ ?cn=<mã chi nhánh> hoặc ?cn=all. `branches` là
 * người đó ở từng chi nhánh đang xem, `me` là phần tử đầu tiên.
 */
export async function branchPage(search: Search, kind: PageKind, permission?: string) {
  const session = await pageUser();
  // Chi nhánh chính đứng đầu danh sách
  const options = await ownedBranches(session.userId);
  const { cn } = await search;
  const { selected, total } = openingView(options, kind, cn);
  const users = await manageBranchesAs(session, selected ? [selected] : options.map((b) => b.id));
  const branches = users.filter((u) => !permission || !!u.grants[permission]);
  if (!branches.length) redirect("/khong-co-quyen");
  const view: BranchView = { options, selected, total };
  return { me: branches[0], branches, view, session };
}

/** Trang chỉ làm với một chi nhánh, mở ra là chi nhánh chính: bàn, máy in, nhóm món, bảng giá. */
export async function oneBranch(
  search: Search,
  permission: string,
  render: (user: SessionUser) => Promise<ReactNode>,
) {
  const { me, view } = await branchPage(search, "single", permission);
  return <BranchScope view={view}>{await render(me)}</BranchScope>;
}
