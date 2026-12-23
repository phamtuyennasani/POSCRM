import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { loadMenus } from "@/components/menu/load";
import { MenuClient } from "./menu-client";

export const metadata: Metadata = { title: "Món" };

// Mở ra là món của chi nhánh chính; chọn "Tất cả chi nhánh" thì là một bảng chung, có cột Chi nhánh.
export default async function MenuPage({ searchParams }: PageProps<"/quan-ly/mon">) {
  const { branches, view } = await branchPage(searchParams, "list", P.MENU);
  return (
    <BranchScope view={view}>
      <MenuClient menus={await loadMenus(branches.map((b) => b.branchId))} />
    </BranchScope>
  );
}
