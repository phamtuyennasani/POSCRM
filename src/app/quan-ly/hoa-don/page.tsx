import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { prisma } from "@/lib/db";
import { hasFull, P } from "@/modules/auth/permissions";
import { manageBranchesAs } from "@/modules/auth/managed-branch";
import type { SessionUser } from "@/modules/auth/session";
import { ownedBranches } from "@/modules/extensions/branches";
import { closedOrderIn } from "@/modules/reports/invoices";
import { ShiftsClient } from "./shifts-client";

export const metadata: Metadata = { title: "Hóa đơn và ca" };

// Hóa đơn và ca: danh sách hóa đơn (1B.5.1), danh sách ca (1B.4.5). Mở ra là chi nhánh chính; chọn "Tất cả chi
// nhánh" để tìm trong mọi nơi (quyết định 151).
export default async function InvoicesShiftsPage({ searchParams }: PageProps<"/quan-ly/hoa-don">) {
  const { branches, view, session } = await branchPage(searchParams, "list", P.REPORT);
  const sp = await searchParams;
  const ids = branches.map((b) => b.branchId);
  const [staff, tables, don] = await Promise.all([
    prisma.user.findMany({
      where: { branchRoles: { some: { branchId: { in: ids } } }, deletedAt: null },
      select: {
        id: true,
        displayName: true,
        branchRoles: { where: { branchId: { in: ids } }, select: { branchId: true } },
      },
      orderBy: { displayName: "asc" },
    }),
    // Bàn, ca nơi nào cũng trùng tên nhau nên chỉ lọc được khi đang xem một chi nhánh
    ids.length === 1
      ? prisma.diningTable.findMany({
          where: { branchId: ids[0], deletedAt: null },
          select: { id: true, name: true },
          orderBy: [{ area: { sortOrder: "asc" } }, { sortOrder: "asc" }],
        })
      : [],
    // Mở thẳng một hóa đơn từ báo cáo (2.10): ?don=<id>, danh sách lấy đúng ngày đóng đơn
    typeof sp.don === "string" ? openOrder(session, sp.don) : null,
  ]);
  // Đang lọc chi nhánh khác thì chuyển bộ lọc về chi nhánh của đơn, để danh sách và chi tiết cùng một nơi
  if (don && view.selected && view.selected !== don.branchId) {
    const code = view.options.find((b) => b.id === don.branchId)?.code;
    if (code) redirect(`/quan-ly/hoa-don?don=${don.id}&cn=${encodeURIComponent(code)}`);
  }
  return (
    <BranchScope view={view}>
      <ShiftsClient
        own={branches.every((b) => b.grants[P.REPORT] === "OWN")}
        reprintAt={branches.filter((b) => b.grants[P.PAYMENT]).map((b) => b.branchId)}
        refundAt={branches.filter((b) => b.grants[P.REFUND]).map((b) => b.branchId)}
        staff={staff.map((u) => ({
          id: u.id,
          name: u.displayName,
          branchIds: u.branchRoles.map((r) => r.branchId),
        }))}
        tables={tables}
        initial={don}
        initialTab={sp.tab === "ca" ? "shifts" : "invoices"}
      />
    </BranchScope>
  );
}

/**
 * Đơn mở từ báo cáo có thể thuộc chi nhánh khác nơi đang lọc: tìm trong mọi chi nhánh người này làm chủ và được
 * xem báo cáo cả quán, không theo bộ lọc.
 */
async function openOrder(session: SessionUser, id: string) {
  const owned = await ownedBranches(session.userId);
  const users = await manageBranchesAs(
    session,
    owned.map((b) => b.id),
  );
  return closedOrderIn(
    users.filter((u) => hasFull(u.grants, P.REPORT)).map((u) => u.branchId),
    id,
  );
}
