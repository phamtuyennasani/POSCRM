import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { ApprovalProvider } from "@/components/auth/approval";
import { KitchenSettings } from "@/components/kitchen/kitchen-settings";

export const metadata: Metadata = { title: "Cài đặt màn hình bếp" };

// Cài đặt màn hình bếp (2.3.4, 2.3.8, 2.3.9): phần lớn lưu riêng trên thiết bị; danh sách món ẩn
// áp dụng mọi màn bếp và cần quyền sửa thực đơn hoặc PIN quản lý (quyết định 60, 63).
export default async function KitchenSettingsPage() {
  const me = await pageUserWith(P.KITCHEN, "other");
  const stations = await prisma.station.findMany({
    where: { branchId: me.branchId, deletedAt: null, active: true },
    orderBy: { sortOrder: "asc" },
    select: { id: true, name: true },
  });
  return (
    <ApprovalProvider>
      <KitchenSettings branchId={me.branchId} stations={stations} />
    </ApprovalProvider>
  );
}
