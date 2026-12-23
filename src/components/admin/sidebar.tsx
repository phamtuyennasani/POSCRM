"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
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
  X,
} from "lucide-react";
import { ADMIN_NAV, type NavGroup } from "./nav";
import { LogoMark } from "@/components/ui/logo";
import { cn } from "@/lib/cn";
import { ALL_BRANCHES } from "@/lib/branch-scope";
import { apiFetch } from "@/lib/client/api";
import { isAdmin, P } from "@/modules/auth/permissions";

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
  roleCode,
  grants,
  mobileOpen,
  close,
}: {
  roleCode?: string | null;
  grants: Record<string, string>;
  mobileOpen: boolean;
  close: () => void;
}) {
  const path = usePathname();
  // Mục khớp dài nhất: /quan-ly/bao-cao/ban-hang chỉ sáng "Bán hàng theo kỳ", không sáng mục cha
  const activeHref = ADMIN_NAV.flatMap((g) => g.children ?? [])
    .map((c) => c.href)
    .filter((h) => path === h || path.startsWith(h + "/"))
    .sort((a, b) => b.length - a.length)[0];
  const activeGroup = ADMIN_NAV.find((g) => g.children?.some((c) => c.href === activeHref))?.key;
  const [open, setOpen] = useState<Record<string, boolean>>(
    activeGroup ? { [activeGroup]: true } : {},
  );

  const nav = (
    <nav
      aria-label="Menu quản lý"
      className="flex thin-scroll h-full flex-col gap-1 overflow-y-auto px-3 py-4 [&>*]:shrink-0"
    >
      <div className="flex items-center gap-3 px-2 pb-4 mb-2 border-b border-line">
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
              className="flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-ghost"
              title={g.phase ? `Làm ở ${g.phase}` : undefined}
            >
              <Icon size={18} strokeWidth={1.8} />
              {g.label}
              {g.phase ? (
                <span className="ml-auto rounded-[6px] bg-sunk-2 px-1.5 text-xs font-semibold text-faint">
                  {g.phase}
                </span>
              ) : null}
            </div>
          ) : (
            <Link
              key={g.key}
              href={g.href!}
              aria-current={active ? "page" : undefined}
              onClick={close}
              className={cn(
                "flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium",
                active ? "bg-brand-100 font-semibold text-brand-800" : "text-ink-2 hover:bg-sunk",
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
                "flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium hover:bg-sunk",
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
              <div className="my-1 ml-5 flex flex-col gap-0.5 border-l border-line pl-2">
                {g.children.map((c) => {
                  const allowed =
                    c.ready &&
                    (!c.owner || isAdmin(roleCode ?? null)) &&
                    (!c.finance || grants[P.REPORT] === "ALL") &&
                    (!c.full || grants[c.permission] === "ALL") &&
                    (!!grants[c.permission] || !!c.alsoFor?.some((x) => grants[x]));
                  const active = c.href === activeHref;
                  return allowed ? (
                    <Link
                      key={c.href}
                      href={c.href}
                      aria-current={active ? "page" : undefined}
                      onClick={close}
                      className={cn(
                        "flex min-h-9 items-center gap-2 rounded-lg px-3 py-1 text-sm leading-tight",
                        active
                          ? "bg-brand-100 font-semibold text-brand-800"
                          : "text-ink-2 hover:bg-sunk",
                      )}
                    >
                      {c.label}
                      {c.badge ? <NavBadge url={c.badge} path={path} /> : null}
                    </Link>
                  ) : (
                    <div
                      key={c.href}
                      className="flex min-h-9 items-center gap-2 rounded-lg px-3 py-1 text-sm leading-tight text-ghost"
                    >
                      {c.label}
                      {c.phase ? (
                        <span className="ml-auto rounded-[6px] bg-sunk-2 px-1.5 text-xs font-semibold text-faint">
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
    </nav>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-[240px] xl:w-[252px] shrink-0 border-r border-line bg-white lg:block print:hidden">
        {nav}
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 bg-black/30 lg:hidden" onClick={close}>
          <div
            className="animate-fade h-full w-[280px] bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              aria-label="Đóng menu"
              onClick={close}
              className="absolute top-3 left-[236px] flex h-9 w-9 items-center justify-center rounded-ctl bg-sunk"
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

/** Số việc cần xem của hôm nay cạnh tên mục; tải lại mỗi khi đổi trang. Bằng 0 hoặc lỗi thì ẩn. */
function NavBadge({ url, path }: { url: string; path: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    apiFetch<{ count: number }>(url, { branch: ALL_BRANCHES })
      .then((r) => alive && setCount(r.count))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [url, path]);
  if (!count) return null;
  return (
    <span
      className="num ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-50 px-1.5 text-xs font-bold text-danger-700"
      title="Số sự việc của hôm nay"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
