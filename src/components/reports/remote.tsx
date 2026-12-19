"use client";
import { ServerEventsEnabled } from "@/lib/client/events";
import { createContext, useContext, type ReactNode } from "react";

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
