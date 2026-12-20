"use client";
import { signOut } from "@/components/auth/idle-lock";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LogOut, MonitorOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKitchenScreen } from "./use-kitchen-screen";

export function KitchenScreen({
  enabled,
  canManage,
  canOrder,
  children,
}: {
  enabled: boolean;
  canManage: boolean;
  canOrder: boolean;
  children: ReactNode;
}) {
  const active = useKitchenScreen(enabled);
  const router = useRouter();
  useEffect(() => {
    if (active !== enabled) router.refresh();
  }, [active, enabled, router]);

  if (active && enabled) return children;
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <section className="flex w-full max-w-md flex-col items-center rounded-card border border-line bg-white p-6 text-center shadow-lift sm:p-8">
        <span className="grid size-14 place-items-center rounded-2xl bg-sunk text-muted">
          <MonitorOff size={28} aria-hidden />
        </span>
        <h1 className="mt-5 text-xl font-bold">Màn hình bếp đã tắt</h1>
        <p className="mt-2 text-sm leading-6 text-subtle">
          Chi nhánh đang phục vụ qua POS. Màn hình này sẽ tự mở lại khi chủ quán bật tính năng.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {canManage || canOrder ? (
            <a
              className="inline-flex h-10 items-center rounded-ctl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800"
              href={canManage ? "/quan-ly/cai-dat?tab=goi-mon" : "/thu-ngan"}
            >
              {canManage ? "Cài đặt gọi món" : "Mở thu ngân"}
            </a>
          ) : null}
          <Button onClick={signOut}>
            <LogOut size={16} /> Đăng xuất
          </Button>
        </div>
      </section>
    </main>
  );
}
