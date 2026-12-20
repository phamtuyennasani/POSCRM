import { RemoteReports } from "@/components/reports/remote";
import { headers } from "next/headers";
import { zone } from "@/modules/access/zone";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/modules/audit/audit";
import { redirect } from "next/navigation";
import { pageUser } from "@/server/auth";
import { AdminSidebar } from "@/components/admin/sidebar";
import { ADMIN_PERMISSIONS } from "@/components/admin/nav";
import { ApprovalProvider } from "@/components/auth/approval";
import { P } from "@/modules/auth/permissions";
import { IdleLock } from "@/components/auth/idle-lock";
import { getSetting } from "@/modules/settings/settings";
import { SystemAlerts } from "@/components/admin/system-alerts";

export default async function AdminLayout({ children }: LayoutProps<"/quan-ly">) {
  const user = await pageUser();
  if (!ADMIN_PERMISSIONS.some((p) => user.grants[p])) redirect("/khong-co-quyen");
  if (zone((await headers()).get("host") ?? "") === "remote") {
    if (user.grants[P.REPORT] !== "ALL" || user.loginMethod !== "PASSWORD") redirect("/tu-xa");
    await writeAudit(
      prisma,
      { userId: user.userId, userName: user.displayName, branchId: user.branchId },
      { action: "remote.view", entityType: "session", entityId: user.sessionId },
    );
    return (
      <main className="admin-main mx-auto max-w-[1520px] space-y-6 p-4 sm:p-6">
        <nav className="print:hidden flex flex-wrap items-center gap-5 rounded-xl bg-brand-950 p-4 text-sm font-semibold text-white">
          <a href="/quan-ly">Tổng quan</a>
          <a href="/quan-ly/bao-cao">Cuối ngày</a>
          <a href="/quan-ly/bao-cao/ban-hang">Bán hàng</a>
          <a href="/quan-ly/bao-cao/huy-giam-hoan">Hủy, giảm, hoàn</a>
          <a href="/quan-ly/bao-cao/bat-thuong">Bất thường</a>
          <form className="ml-auto" method="POST" action="/api/auth/logout">
            <button>Đăng xuất</button>
          </form>
        </nav>
        <RemoteReports>{children}</RemoteReports>
      </main>
    );
  }
  const [idleMinutes, kitchenScreenEnabled] = await Promise.all([
    getSetting(user.branchId, "auth.idleLockMinutes"),
    getSetting(user.branchId, "kitchen.screenEnabled"),
  ]);
  return (
    <ApprovalProvider>
      <IdleLock minutes={idleMinutes} />
      <div className="flex min-h-screen flex-col lg:flex-row">
        <AdminSidebar
          user={{ name: user.displayName, roleName: user.roleName, roleCode: user.roleCode }}
          grants={user.grants}
          kitchenScreenEnabled={kitchenScreenEnabled}
          canPos={!!(user.grants[P.ORDER] || user.grants[P.PAYMENT])}
        />
        <main className="admin-main mx-auto w-full min-w-0 max-w-[1560px] flex-1 px-4 py-5 sm:p-6 xl:p-8">
          {user.grants[P.SYSTEM] ? <SystemAlerts /> : null}
          {children}
        </main>
      </div>
    </ApprovalProvider>
  );
}
