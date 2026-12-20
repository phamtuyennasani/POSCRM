import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { listUsers } from "@/modules/users/users";
import { listRoles } from "@/modules/users/roles";
import { UsersClient } from "./users-client";

export const metadata: Metadata = { title: "Người dùng" };

export default async function UsersPage() {
  const me = await pageUserWith(P.SYSTEM);
  const [users, roles] = await Promise.all([listUsers(me.branchId), listRoles(me.branchId)]);
  return (
    <UsersClient
      meId={me.userId}
      branchName={me.branchName}
      users={users.map((u) => ({
        ...u,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        lockedUntil: u.lockedUntil?.toISOString() ?? null,
      }))}
      roles={roles.map((r) => ({ id: r.id, name: r.name, code: r.code }))}
    />
  );
}
