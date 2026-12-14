import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { AuditClient } from "./audit-client";

export const metadata: Metadata = { title: "Nhật ký thao tác" };

export default async function AuditPage() {
  const me = await pageUserWith(P.SYSTEM);
  const users = await prisma.user.findMany({
    where: { branchRoles: { some: { branchId: me.branchId } } },
    select: { id: true, displayName: true },
    orderBy: { displayName: "asc" },
  });
  return <AuditClient users={users} />;
}
