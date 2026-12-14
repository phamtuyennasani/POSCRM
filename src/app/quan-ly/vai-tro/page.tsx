import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { listRoles } from "@/modules/users/roles";
import { RolesClient } from "./roles-client";

export const metadata: Metadata = { title: "Vai trò, quyền" };

export default async function RolesPage() {
  const me = await pageUserWith(P.SYSTEM);
  return <RolesClient roles={await listRoles(me.branchId)} />;
}
