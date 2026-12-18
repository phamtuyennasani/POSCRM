"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LayoutGrid,
  ReceiptText,
  AlignLeft,
  Grid2x2,
  Users,
  Package,
  Wallet,
  UserRound,
  BarChart3,
  Settings,
  ChevronRight,
  LogOut,
  Lock,
  Menu,
  X,
} from "lucide-react";
import { ADMIN_NAV, type NavGroup } from "./nav";
import { LogoMark } from "@/components/ui/logo";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/text";
import { apiFetch } from "@/lib/client/api";
import { lockScreen } from "@/components/auth/idle-lock";
import { P } from "@/modules/auth/permissions";

const ICONS: Record<NavGroup["icon"], typeof LayoutGrid> = {
  dashboard: LayoutGrid,
  receipt: ReceiptText,
  menu: AlignLeft,
  store: Grid2x2,
  users: Users,
  box: Package,
  wallet: Wallet,
  staff: UserRound,
  chart: BarChart3,
  gear: Settings,
};

export function AdminSidebar({
  user,
  grants,
  canPos,
}: {
  user: { name: string; roleName: string };
  grants: Record<string, string>;
  canPos: boolean;
}) {
  const path = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const activeGroup = ADMIN_NAV.find((g) =>
    g.children?.some((c) => path === c.href || path.startsWith(c.href + "/")),
  )?.key;
  const [open, setOpen] = useState<Record<string, boolean>>(
    activeGroup ? { [activeGroup]: true } : {},
  );

  async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.replace("/dang-nhap"); // tải lại hẳn trang để xóa dữ liệu của người trước
  }

  const nav = (
    <nav
      aria-label="Menu quản lý"
      className="flex h-full flex-col gap-0.5 overflow-y-auto px-3 py-[18px]"
    >
      <div className="flex items-center gap-2.5 px-2 pb-3.5">
        <LogoMark dark />
        <div className="leading-tight">
          <div className="text-base font-bold">PosCRM</div>
          <div className="text-xs text-subtle">Quản lý nhà hàng</div>
        </div>
      </div>
      {ADMIN_NAV.map((g) => {
        const Icon = ICONS[g.icon];
        const disabled = !g.children && (!g.ready || (g.permission && !grants[g.permission]));
        if (!g.children) {
          const active = g.href === path;
          return disabled ? (
            <div
              key={g.key}
              className="flex h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] text-ghost"
              title={g.phase ? `Làm ở ${g.phase}` : undefined}
            >
              <Icon size={18} strokeWidth={1.8} />
              {g.label}
              {g.phase ? (
                <span className="ml-auto rounded-[6px] bg-sunk-2 px-1.5 text-[11px] font-semibold text-faint">
                  {g.phase}
                </span>
              ) : null}
            </div>
          ) : (
            <Link
              key={g.key}
              href={g.href!}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium",
                active ? "bg-brand-950 text-white" : "text-ink hover:bg-sunk",
              )}
            >
              <Icon size={18} strokeWidth={1.8} />
              {g.label}
            </Link>
          );
        }
        const isOpen = open[g.key] ?? false;
        const groupActive = g.key === activeGroup;
        return (
          <div key={g.key}>
            <button
              onClick={() => setOpen((o) => ({ ...o, [g.key]: !isOpen }))}
              aria-expanded={isOpen}
              className={cn(
                "flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[15px] font-medium hover:bg-sunk",
                groupActive ? "font-semibold text-brand-950" : "text-ink",
              )}
            >
              <Icon size={18} strokeWidth={1.8} />
              {g.label}
              <ChevronRight
                size={14}
                strokeWidth={2.2}
                className={cn("ml-auto transition-transform", isOpen && "rotate-90")}
              />
            </button>
            {isOpen ? (
              <div className="my-1 ml-[22px] flex flex-col gap-0.5 border-l border-line pl-2">
                {g.children.map((c) => {
                  const allowed =
                    c.ready &&
                    (!c.full || grants[c.permission] === "ALL") &&
                    (!!grants[c.permission] || !!c.alsoFor?.some((x) => grants[x]));
                  const active = path === c.href || path.startsWith(c.href + "/");
                  return allowed ? (
                    <Link
                      key={c.href}
                      href={c.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex h-[34px] items-center rounded-[8px] px-2.5 text-sm",
                        active
                          ? "bg-brand-950 font-semibold text-white"
                          : "text-ink-2 hover:bg-sunk",
                      )}
                    >
                      {c.label}
                    </Link>
                  ) : (
                    <div
                      key={c.href}
                      className="flex h-[34px] items-center rounded-[8px] px-2.5 text-sm text-ghost"
                    >
                      {c.label}
                      {c.phase ? (
                        <span className="ml-auto rounded-[6px] bg-sunk-2 px-1.5 text-[11px] font-semibold text-faint">
                          {c.phase}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
      <div className="mt-auto flex flex-col gap-3 pt-6">
        {canPos ? (
          <Link
            href="/thu-ngan"
            className="flex h-[42px] items-center justify-center rounded-[12px] border border-gold-100 bg-gold-50 text-sm font-bold text-gold-900"
          >
            Mở màn thu ngân
          </Link>
        ) : null}
        {grants[P.KITCHEN] ? (
          <Link
            href="/bep"
            className="flex h-[42px] items-center justify-center rounded-[12px] border border-line-2 bg-white text-sm font-bold text-ink hover:bg-sunk"
          >
            Mở màn bếp
          </Link>
        ) : null}
        <div className="flex items-center gap-2.5 px-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gold-600 text-sm font-bold text-white">
            {initials(user.name, 1)}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-semibold">{user.name}</div>
            <div className="truncate text-xs text-subtle">{user.roleName}</div>
          </div>
          <button
            onClick={lockScreen}
            aria-label="Khóa màn hình"
            title="Khóa màn hình"
            className="flex h-9 w-9 items-center justify-center rounded-[9px] text-subtle hover:bg-sunk hover:text-ink"
          >
            <Lock size={17} />
          </button>
          <button
            onClick={logout}
            aria-label="Đăng xuất"
            title="Đăng xuất"
            className="flex h-9 w-9 items-center justify-center rounded-[9px] text-subtle hover:bg-sunk hover:text-ink"
          >
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 border-r border-line bg-white lg:block print:hidden">
        {nav}
      </aside>
      <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-white px-4 py-2.5 lg:hidden print:hidden">
        <button
          aria-label="Mở menu"
          onClick={() => setMobileOpen(true)}
          className="flex h-10 w-10 items-center justify-center rounded-[10px] hover:bg-sunk"
        >
          <Menu size={20} />
        </button>
        <LogoMark dark size={30} />
        <span className="font-bold">PosCRM</span>
      </div>
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/30 lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="animate-fade h-full w-[280px] bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              aria-label="Đóng menu"
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 left-[236px] flex h-9 w-9 items-center justify-center rounded-[9px] bg-sunk"
            >
              <X size={16} />
            </button>
            {nav}
          </div>
        </div>
      ) : null}
    </>
  );
}
