"use client";

import { useEffect } from "react";
import { apiFetch, beginSessionExit } from "@/lib/client/api";

const EVENT = "poscrm_session_change";
export function enterWorkspace(home: string) {
  beginSessionExit();
  try {
    // Các thẻ cũ không được giữ màn hình và quyền của người vừa đổi ca.
    localStorage.setItem(EVENT, home + "|" + Date.now());
  } catch {
    /* Trình duyệt riêng tư có thể không cho dùng bộ nhớ cục bộ. */
  }
  window.location.replace(home);
}

async function endSession(lock: boolean) {
  if (!beginSessionExit()) return;
  // Che ngay dữ liệu và chặn thao tác cả khi mạng đang chập chờn.
  const mask = document.createElement("dialog");
  mask.className =
    "fixed inset-0 m-0 grid h-dvh max-h-none w-full max-w-none place-items-center bg-brand-950 px-8 text-center font-semibold text-white";
  mask.oncancel = (e) => e.preventDefault();
  mask.textContent = lock ? "Đang khóa màn hình…" : "Đang đăng xuất…";
  document.body.appendChild(mask);
  mask.showModal();
  for (;;) {
    try {
      await apiFetch(lock ? "/api/auth/logout?lock=1" : "/api/auth/logout", { method: "POST" });
      break;
    } catch {
      mask.textContent = "Chưa kết nối được máy chủ. Đang thử lại…";
      await new Promise((resolve) => window.setTimeout(resolve, 2500));
    }
  }
  enterWorkspace(lock ? "/khoa-man-hinh" : "/dang-nhap");
}
export const lockScreen = () => endSession(true);
export const signOut = () => endSession(false);

export function IdleLock({ minutes }: { minutes: number }) {
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key !== EVENT) return;
      beginSessionExit();
      window.location.replace(e.newValue?.startsWith("/khoa-man-hinh|") ? "/khoa-man-hinh" : "/");
    };
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", restored);
    let timer = 0;
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(lockScreen, minutes * 60_000);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    if (minutes > 0) {
      events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
      reset();
    }
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", restored);
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [minutes]);
  return null;
}
