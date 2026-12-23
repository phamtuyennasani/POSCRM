import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { listRoles } from "@/modules/users/roles";
import { RolesClient } from "./roles-client";

export const metadata: Metadata = { title: "Vai trò, quyền" };

// Mỗi chi nhánh có bộ vai trò riêng nên bảng quyền luôn là của một nơi, không xem gộp.
export default async function RolesPage({ searchParams }: PageProps<"/quan-ly/vai-tro">) {
  const { me, view } = await branchPage(searchParams, "single", P.SYSTEM);
  return (
    <BranchScope view={view}>
      <RolesClient roles={await listRoles(me.branchId)} />
    </BranchScope>
  );
}
