import type { Metadata } from "next";
import Link from "next/link";
import { pageUser } from "@/server/auth";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader, Stat, Notice } from "@/components/ui/card";
import { listenerCount } from "@/modules/realtime/bus";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Tổng quan" };

// Trang Tổng quan. Số liệu bán hàng (doanh thu, bàn, món bán chạy) có ở 1B.5.4;
// ở GĐ0 trang hiện tình trạng hệ thống.
export default async function DashboardPage() {
  const me = await pageUser();
  const [users, failedJobs, pendingJobs, lastBackup, lastLogins] = await Promise.all([
    prisma.userBranchRole.count({
      where: { branchId: me.branchId, user: { active: true, deletedAt: null } },
    }),
    prisma.outboxJob.count({ where: { branchId: me.branchId, status: "FAILED" } }),
    prisma.outboxJob.count({
      where: { branchId: me.branchId, status: { in: ["PENDING", "RETRYING", "RUNNING"] } },
    }),
    prisma.outboxJob.findFirst({
      where: { branchId: me.branchId, type: "backup", status: "DONE" },
      orderBy: { finishedAt: "desc" },
    }),
    prisma.auditLog.findMany({
      where: { branchId: me.branchId, action: "auth.login" },
      orderBy: { id: "desc" },
      take: 6,
    }),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={`Xin chào, ${me.displayName}`}
        description={`${me.branchName} · ${me.roleName}`}
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Thiết bị đang kết nối"
          value={listenerCount()}
          hint="Trang đang mở nhận cập nhật tức thời"
        />
        <Stat label="Người dùng đang dùng" value={users} />
        <Stat label="Việc đang chờ" value={pendingJobs} hint="In, hóa đơn điện tử, sao lưu" />
        <Stat
          label="Việc lỗi cần xử lý"
          value={failedJobs}
          tone={failedJobs ? "danger" : undefined}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="pb-5">
          <CardHeader title="Đăng nhập gần đây" />
          <ul className="mt-3 flex flex-col px-5">
            {lastLogins.map((l) => (
              <li
                key={l.id}
                className="flex justify-between border-b border-line-soft py-2.5 text-sm last:border-0"
              >
                <span>
                  <b>{l.userName}</b>{" "}
                  <span className="text-subtle">· {l.deviceName ?? "thiết bị chưa đặt tên"}</span>
                </span>
                <span className="num text-subtle">{formatDateTime(l.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="pb-5">
          <CardHeader title="Sao lưu" />
          <div className="px-5 pt-3 text-sm">
            {lastBackup?.finishedAt
              ? `Bản gần nhất lúc ${formatDateTime(lastBackup.finishedAt)}.`
              : "Chưa có bản sao lưu tự động."}{" "}
            <Link href="/quan-ly/he-thong" className="font-semibold text-brand-700">
              Xem hàng đợi, sao lưu
            </Link>
          </div>
          <Notice tone="gold" className="mx-5 mt-4">
            Doanh thu trong ngày, bàn đang dùng, món bán chạy và hủy món theo lý do hiện ở đây khi
            có chức năng bán hàng (Giai đoạn 1).
          </Notice>
        </Card>
      </div>
    </div>
  );
}
