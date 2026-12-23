"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Lock, LogOut, Menu } from "lucide-react";
import type { BranchOption } from "@/lib/branch-scope";
import { BranchScopeContext } from "@/lib/client/branch-scope";
import { listenEveryBranch } from "@/lib/client/events";
import { initials } from "@/lib/text";
import { lockScreen, signOut } from "@/components/auth/idle-lock";
import { LogoMark } from "@/components/ui/logo";
import { AdminSidebar } from "./sidebar";

/**
 * Khung trang Quản lý: menu bên trái, thanh trên cùng, nội dung chiếm hết phần còn lại. Mọi trang mở ra là số của
 * tất cả chi nhánh; lọc từng nơi bằng hàng lọc dưới tiêu đề trang.
 * Không có lối sang thu ngân hay bếp: chủ quán quản lý từ nơi khác, còn các màn đó chạy ở từng chi nhánh.
 */
export function AdminShell({
  user,
  grants,
  branches,
  children,
}: {
  user: { name: string; roleName: string; roleCode?: string | null };
  grants: Record<string, string>;
  branches: BranchOption[];
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    listenEveryBranch(true);
    return () => listenEveryBranch(false);
  }, []);
  const icon =
    "flex h-10 w-10 items-center justify-center rounded-ctl text-muted hover:bg-sunk hover:text-ink";

  return (
    <BranchScopeContext value={{ options: branches, selected: null, total: true, shell: true }}>
      <div className="flex min-h-screen">
        <AdminSidebar
          roleCode={user.roleCode}
          grants={grants}
          mobileOpen={menuOpen}
          close={() => setMenuOpen(false)}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-white px-3 sm:px-6 print:hidden">
            <button
              type="button"
              aria-label="Mở menu"
              onClick={() => setMenuOpen(true)}
              className={icon + " lg:hidden"}
            >
              <Menu size={20} />
            </button>
            <span className="hidden sm:block lg:hidden">
              <LogoMark dark size={30} />
            </span>
            <div className="ml-auto flex items-center">
              <span className="mr-2 hidden items-center gap-2.5 md:flex">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
                  {initials(user.name, 1)}
                </span>
                <span className="max-w-40 leading-tight">
                  <span className="block truncate text-sm font-semibold">{user.name}</span>
                  <span className="block truncate text-xs text-subtle">{user.roleName}</span>
                </span>
              </span>
              <button
                type="button"
                onClick={lockScreen}
                aria-label="Khóa màn hình"
                title="Khóa màn hình"
                className={icon}
              >
                <Lock size={18} />
              </button>
              <button
                type="button"
                onClick={signOut}
                aria-label="Đăng xuất"
                title={`Đăng xuất ${user.name}`}
                className={icon}
              >
                <LogOut size={18} />
              </button>
            </div>
          </header>
          <main className="admin-main w-full min-w-0 flex-1 px-4 py-5 sm:p-6">{children}</main>
        </div>
      </div>
    </BranchScopeContext>
  );
}
