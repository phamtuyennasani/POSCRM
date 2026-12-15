import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { ShiftsClient } from "./shifts-client";

export const metadata: Metadata = { title: "Hóa đơn và ca" };

// Hóa đơn và ca: danh sách hóa đơn (1B.5.1), danh sách ca (1B.4.5).
export default async function InvoicesShiftsPage({ searchParams }: PageProps<"/quan-ly/hoa-don">) {
  const me = await pageUserWith(P.REPORT);
  const sp = await searchParams;
  const [staff, tables] = await Promise.all([
    prisma.user.findMany({
      where: { branchRoles: { some: { branchId: me.branchId } }, deletedAt: null },
      select: { id: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
    prisma.diningTable.findMany({
      where: { branchId: me.branchId, deletedAt: null },
      select: { id: true, name: true, area: { select: { sortOrder: true } } },
      orderBy: [{ area: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    }),
  ]);
  return (
    <ShiftsClient
      own={me.grants[P.REPORT] === "OWN"}
      canReprint={!!me.grants[P.PAYMENT]}
      canRefund={!!me.grants[P.REFUND]}
      staff={staff.map((u) => ({ id: u.id, name: u.displayName }))}
      tables={tables.map((t) => ({ id: t.id, name: t.name }))}
      initialTab={sp.tab === "ca" ? "shifts" : "invoices"}
    />
  );
}
