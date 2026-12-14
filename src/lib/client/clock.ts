"use client";

import { useSyncExternalStore } from "react";

// Đồng hồ dùng chung cho màn hình (đăng nhập, đầu màn thu ngân). Làm tròn tới phút,
// kiểm tra mỗi 5 giây nên giờ hiển thị đổi chậm nhất 5 giây sau khi sang phút mới.
let current = 0;

function snapshot() {
  const minute = Math.floor(Date.now() / 60_000) * 60_000;
  if (minute !== current) current = minute;
  return current;
}

function subscribe(cb: () => void) {
  const id = window.setInterval(cb, 5_000);
  return () => window.clearInterval(id);
}

/** Thời điểm hiện tại (tròn phút); khi dựng trên máy chủ trả null để tránh lệch giờ. */
export function useNow(): Date | null {
  const t = useSyncExternalStore(subscribe, snapshot, () => 0);
  return t ? new Date(t) : null;
}

/** Đọc một cookie phía trình duyệt (không dùng cho cookie chỉ máy chủ đọc). */
export function useCookie(name: string): string {
  return useSyncExternalStore(
    () => () => {},
    () => {
      const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
      return m ? decodeURIComponent(m[1]) : "";
    },
    () => "",
  );
}
