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
  const idleMinutes = await getSetting(user.branchId, "auth.idleLockMinutes");
  return (
    <ApprovalProvider>
      <IdleLock minutes={idleMinutes} />
      <div className="flex min-h-screen flex-col lg:flex-row">
        <AdminSidebar
          user={{ name: user.displayName, roleName: user.roleName }}
          grants={user.grants}
          canPos={!!(user.grants[P.ORDER] || user.grants[P.PAYMENT])}
        />
        <main className="min-w-0 flex-1 px-5 py-6 lg:px-[30px] lg:py-7">
          {user.grants[P.SYSTEM] ? <SystemAlerts /> : null}
          {children}
        </main>
      </div>
    </ApprovalProvider>
  );
}
