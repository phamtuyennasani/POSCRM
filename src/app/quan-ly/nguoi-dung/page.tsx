import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { mapLimit } from "@/lib/map-limit";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { listUsersOf } from "@/modules/users/users";
import { listRoles } from "@/modules/users/roles";
import { UsersClient } from "./users-client";

export const metadata: Metadata = { title: "Người dùng" };

// Mở ra là người dùng của chi nhánh chính, xem chung mọi chi nhánh được; vai trò thì mỗi nơi một bộ riêng.
export default async function UsersPage({ searchParams }: PageProps<"/quan-ly/nguoi-dung">) {
  const { branches, view, session } = await branchPage(searchParams, "list", P.SYSTEM);
  const [users, roles] = await Promise.all([
    listUsersOf(branches.map((b) => b.branchId)),
    mapLimit(branches, async ({ branchId }) =>
      (await listRoles(branchId)).map((r) => ({ id: r.id, name: r.name, code: r.code, branchId })),
    ),
  ]);
  return (
    <BranchScope view={view}>
      <UsersClient
        meId={session.userId}
        users={users.map((u) => ({
          ...u,
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          lockedUntil: u.lockedUntil?.toISOString() ?? null,
        }))}
        roles={roles.flat()}
      />
    </BranchScope>
  );
}
