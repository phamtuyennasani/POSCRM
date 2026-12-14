"use client";

import { useEffect } from "react";
import { apiFetch } from "@/lib/client/api";

// Khóa màn hình (0.3.3): kết thúc phiên trên thiết bị này và về màn nhập PIN, chọn sẵn người vừa dùng.
// Tự khóa sau số phút không chạm máy theo cài đặt "auth.idleLockMinutes" (0 là không tự khóa).

export async function lockScreen() {
  await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  window.location.replace("/dang-nhap?khoa=1");
}

export function IdleLock({ minutes }: { minutes: number }) {
  useEffect(() => {
    if (!minutes || minutes <= 0) return;
    let timer = 0;
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(lockScreen, minutes * 60_000);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [minutes]);
  return null;
}
