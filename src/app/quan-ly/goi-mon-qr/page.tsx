import { prisma } from "@/lib/db";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { pendingRequests } from "@/modules/guest/requests";
import { guestBase, signed } from "@/modules/guest/catalog";
import { QrAdmin } from "@/components/guest/admin";
export default async function Page() {
  const { branchId } = await pageUserWith(P.SYSTEM);
  const [p, tables, items, rows] = await Promise.all([
    prisma.guestPolicy.findUnique({ where: { branchId } }),
    prisma.diningTable.findMany({
      where: { branchId, active: true, deletedAt: null, area: { active: true, deletedAt: null } },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.product.findMany({
      where: { branchId, active: true, deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    pendingRequests(branchId, true),
  ]);
  const base = guestBase();
  const link = (id: string) => base + "/khach#ma=" + signed(p ?? { branchId, revision: 1 }, id);
  return (
    <QrAdmin
      p={p}
      base={base}
      tables={tables.map((t) => ({ id: t.id, name: t.name, path: link(t.id) }))}
      book={base + "/khach#dat=" + signed(p ?? { branchId, revision: 1 }, "book")}
      items={items}
      rows={rows}
      credit={!!process.env.POS_CREDIT_SECRET}
    />
  );
}
