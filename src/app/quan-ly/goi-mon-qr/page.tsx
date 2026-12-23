import { prisma } from "@/lib/db";
import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { pendingRequests } from "@/modules/guest/requests";
import { guestBase, signed } from "@/modules/guest/catalog";
import { QrAdmin } from "@/components/guest/admin";

// Mỗi chi nhánh có cài đặt gọi món và bộ mã bàn riêng, mở ra là chi nhánh chính.
export default function Page({ searchParams }: PageProps<"/quan-ly/goi-mon-qr">) {
  return oneBranch(searchParams, P.SYSTEM, async ({ branchId }) => {
    const [p, tables, items, rows, gateways] = await Promise.all([
      prisma.guestPolicy.findUnique({ where: { branchId } }),
      prisma.diningTable.findMany({
        where: {
          branchId,
          active: true,
          deletedAt: null,
          area: { active: true, deletedAt: null },
        },
        include: { area: { select: { name: true } } },
        orderBy: [{ area: { sortOrder: "asc" } }, { sortOrder: "asc" }],
      }),
      prisma.product.findMany({
        where: { branchId, active: true, deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      pendingRequests(branchId, true),
      prisma.gatewayLink.count({ where: { branchId, enabled: true } }),
    ]);
    const base = guestBase();
    const link = (id: string) => base + "/khach#ma=" + signed(p ?? { branchId, revision: 1 }, id);
    return (
      <QrAdmin
        p={p}
        base={base}
        tables={tables.map((t) => ({
          id: t.id,
          name: t.name,
          area: t.area.name,
          path: link(t.id),
        }))}
        book={base + "/khach#dat=" + signed(p ?? { branchId, revision: 1 }, "book")}
        items={items}
        rows={rows}
        credit={!!process.env.POS_CREDIT_SECRET}
        gateway={gateways > 0}
      />
    );
  });
}
