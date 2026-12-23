import { BranchLink, BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { mergeDashboards } from "@/modules/reports/merge";
import { headers } from "next/headers";
import { zone } from "@/modules/access/zone";
import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { mapLimit } from "@/lib/map-limit";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader, Stat, Notice } from "@/components/ui/card";
import { listenerCount } from "@/modules/realtime/bus";
import { formatDateTime } from "@/lib/format";
import { P } from "@/modules/auth/permissions";
import { dashboard } from "@/modules/reports/dashboard";
import { DASHBOARD_RANGES, type DashboardRange } from "@/modules/reports/shared";
import { backupStatus } from "@/modules/system/alerts";
import { SalesDashboard } from "./sales-dashboard";

export const metadata: Metadata = { title: "Tổng quan" };

// Trang Tổng quan: số liệu bán hàng cho người xem được báo cáo cả quán (1B.5.4),
// rồi tình trạng hệ thống (GĐ0).
export default async function DashboardPage({ searchParams }: PageProps<"/quan-ly">) {
  const { me, branches, view } = await branchPage(searchParams, "report");
  const ky = (await searchParams).ky;
  const range = (DASHBOARD_RANGES as readonly string[]).includes(String(ky))
    ? (ky as DashboardRange)
    : "today";
  // Mở ra là số của mọi chi nhánh cộng lại; lọc một nơi thì chỉ còn nơi đó (quyết định 151, 152)
  const full = branches.filter((b) => b.grants[P.REPORT] === "ALL");
  const sales = full.length
    ? mergeDashboards(
        await mapLimit(full, async (b) => ({
          branchId: b.branchId,
          data: await dashboard(b.branchId, range),
        })),
      )
    : null;
  if (zone((await headers()).get("host") ?? "") === "remote")
    return <BranchScope view={view}>{sales ? <SalesDashboard d={sales} /> : null}</BranchScope>;
  const ids = branches.map((b) => b.branchId);
  const [users, failedJobs, pendingJobs, lastBackup, lastLogins] = await Promise.all([
    prisma.user.count({
      where: { active: true, deletedAt: null, branchRoles: { some: { branchId: { in: ids } } } },
    }),
    prisma.outboxJob.count({ where: { branchId: { in: ids }, status: "FAILED" } }),
    prisma.outboxJob.count({
      where: {
        branchId: { in: ids },
        status: { in: ["PENDING", "RETRYING", "RUNNING", "WAITING", "SENT"] },
      },
    }),
    // Các chi nhánh chạy chung một máy chủ nên sao lưu là một
    backupStatus(me.branchId),
    prisma.auditLog.findMany({
      where: { branchId: { in: ids }, action: "auth.login" },
      orderBy: { id: "desc" },
      take: 6,
    }),
  ]);
  return (
    <BranchScope view={view}>
      <div className="flex flex-col gap-5">
        {sales ? (
          <>
            <SalesDashboard d={sales} />
            <h2 className="mt-3 text-[17px] font-bold">Hệ thống</h2>
          </>
        ) : (
          <>
            <PageHeader
              title={`Xin chào, ${me.displayName}`}
              description={
                (view.selected || branches.length === 1 ? me.branchName : "Tất cả chi nhánh") +
                ` · ${me.roleName}`
              }
            />
            {me.grants[P.REPORT] ? (
              <Notice tone="blue">
                Số liệu bán hàng cả quán chỉ quản lý, chủ quán xem. Xem hóa đơn và báo cáo các ca
                của bạn ở{" "}
                <Link href="/quan-ly/hoa-don" className="font-semibold">
                  Hóa đơn và ca
                </Link>{" "}
                và{" "}
                <Link href="/quan-ly/bao-cao?tab=ca" className="font-semibold">
                  Báo cáo
                </Link>
                .
              </Notice>
            ) : null}
          </>
        )}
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
            hint={
              failedJobs ? (
                <BranchLink href="/quan-ly/he-thong" className="font-semibold underline">
                  Xem hàng đợi
                </BranchLink>
              ) : undefined
            }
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
            <div className="flex flex-col gap-2 px-5 pt-3 text-sm">
              <div>
                {lastBackup.lastOkAt
                  ? `Bản gần nhất lúc ${formatDateTime(lastBackup.lastOkAt)}.`
                  : "Chưa có bản sao lưu nào."}{" "}
                {lastBackup.externalDir
                  ? lastBackup.externalPresent
                    ? "Ổ cứng ngoài đang cắm."
                    : "Không thấy ổ cứng ngoài."
                  : "Chưa khai báo ổ cứng ngoài."}
              </div>
              {lastBackup.alerts.some((a) => a.level === "error") ? (
                <div className="font-semibold text-danger-700">Sao lưu đang lỗi, cần xử lý.</div>
              ) : null}
              <Link href="/quan-ly/he-thong?tab=sao-luu" className="font-semibold text-brand-700">
                Xem sao lưu
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </BranchScope>
  );
}
