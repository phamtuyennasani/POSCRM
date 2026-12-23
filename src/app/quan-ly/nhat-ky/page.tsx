import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { AuditClient } from "./audit-client";

export const metadata: Metadata = { title: "Nhật ký thao tác" };

// Mở ra là nhật ký của chi nhánh chính; chọn "Tất cả chi nhánh" thì một bảng chung (quyết định 151).
export default async function AuditPage({ searchParams }: PageProps<"/quan-ly/nhat-ky">) {
  const { branches, view } = await branchPage(searchParams, "list", P.SYSTEM);
  const ids = branches.map((b) => b.branchId);
  const users = await prisma.user.findMany({
    where: { branchRoles: { some: { branchId: { in: ids } } } },
    select: {
      id: true,
      displayName: true,
      branchRoles: { where: { branchId: { in: ids } }, select: { branchId: true } },
    },
    orderBy: { displayName: "asc" },
  });
  return (
    <BranchScope view={view}>
      <AuditClient
        users={users.map((u) => ({
          id: u.id,
          displayName: u.displayName,
          branchIds: u.branchRoles.map((r) => r.branchId),
        }))}
      />
    </BranchScope>
  );
}
