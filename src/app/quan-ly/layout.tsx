import { RemoteNav, RemoteReports } from "@/components/reports/remote";
import { headers } from "next/headers";
import { zone } from "@/modules/access/zone";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/modules/audit/audit";
import { redirect } from "next/navigation";
import { pageUser } from "@/server/auth";
import { AdminShell } from "@/components/admin/shell";
import { ownedBranches } from "@/modules/extensions/branches";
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
      <main className="admin-main space-y-6 p-4 sm:p-6">
        <nav className="print:hidden flex flex-wrap items-center gap-5 rounded-xl bg-brand-950 p-4 text-sm font-semibold text-white">
          <RemoteNav />
          <form method="POST" action="/api/auth/logout" className="ml-auto">
            <button>Đăng xuất</button>
          </form>
        </nav>
        <RemoteReports>{children}</RemoteReports>
      </main>
    );
  }
  const idleMinutes = await getSetting(user.branchId, "auth.idleLockMinutes");
  return (
    <ApprovalProvider>
      <IdleLock minutes={idleMinutes} />
      <AdminShell
        user={{ name: user.displayName, roleName: user.roleName, roleCode: user.roleCode }}
        grants={user.grants}
        branches={await ownedBranches(user.userId)}
      >
        {user.grants[P.SYSTEM] ? <SystemAlerts /> : null}
        {children}
      </AdminShell>
    </ApprovalProvider>
  );
}
