"use client";

import { useState } from "react";
import { useServerEvents } from "@/lib/client/events";

// Nhận cấu hình hiện hành cả khi nối lại sau lúc mất mạng.
function useKitchenFlag(initial: boolean, event: string, key: string) {
  const [enabled, setEnabled] = useState(initial);
  useServerEvents([event], ({ data }) => {
    const value = (data as Record<string, unknown> | undefined)?.[key];
    if (typeof value === "boolean") setEnabled(value);
  });
  return enabled;
}

export function useKitchenScreen(initial: boolean) {
  return useKitchenFlag(initial, "kitchen.screen", "kitchenScreenEnabled");
}

export function useKitchenPrint(initial: boolean) {
  return useKitchenFlag(initial, "kitchen.print", "kitchenPrintEnabled");
}
