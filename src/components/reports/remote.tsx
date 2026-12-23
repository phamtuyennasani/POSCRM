"use client";
import { ServerEventsEnabled } from "@/lib/client/events";
import { createContext, useContext, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

// Proxy kiểm soát quyền truy cập. Cờ này chỉ điều chỉnh các nút hiển thị trên trang.
const RemoteContext = createContext(false);
export function RemoteReports({ children }: { children: ReactNode }) {
  return (
    <ServerEventsEnabled.Provider value={false}>
      <RemoteContext.Provider value={true}>{children}</RemoteContext.Provider>
    </ServerEventsEnabled.Provider>
  );
}
export function useRemoteReport() {
  return useContext(RemoteContext);
}

const PAGES = [
  ["/quan-ly", "Tổng quan"],
  ["/quan-ly/bao-cao", "Cuối ngày"],
  ["/quan-ly/bao-cao/ban-hang", "Bán hàng"],
  ["/quan-ly/bao-cao/huy-giam-hoan", "Hủy, giảm, hoàn"],
  ["/quan-ly/bao-cao/bat-thuong", "Bất thường"],
];

/** Menu của tên miền chỉ xem báo cáo: sang báo cáo khác vẫn giữ chi nhánh đang lọc. */
export function RemoteNav() {
  const cn = useSearchParams().get("cn");
  return PAGES.map(([href, label]) => (
    <a key={href} href={cn ? `${href}?cn=${encodeURIComponent(cn)}` : href}>
      {label}
    </a>
  ));
}
