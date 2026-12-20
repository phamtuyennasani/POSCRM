"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_SHORTCUTS, readShortcuts, type Shortcuts } from "./shortcuts";

// Tùy chọn hiển thị riêng từng máy thu ngân (1A.5.18), lưu trong trình duyệt.
export interface PosPrefs {
  shortcuts: Shortcuts;
  menuSort: "popular" | "menu";
  showComboParts: boolean;
  tileSize: "sm" | "md" | "lg";
  jumpToMenu: boolean;
  /** Kêu một tiếng khi bếp báo món xong, hết món (2.5.2, quyết định 69) */
  noticeBell: boolean;
}

const KEY = "poscrm_pos_prefs";
const DEFAULTS: PosPrefs = {
  shortcuts: DEFAULT_SHORTCUTS,
  menuSort: "popular",
  showComboParts: true,
  tileSize: "md",
  jumpToMenu: true,
  noticeBell: true,
};
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: PosPrefs } | null = null;

function read(): PosPrefs {
  const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
  if (cache && cache.raw === raw) return cache.value;
  let value = DEFAULTS;
  try {
    if (raw) {
      const saved = JSON.parse(raw) as Partial<PosPrefs>;
      value = { ...DEFAULTS, ...saved, shortcuts: readShortcuts(saved.shortcuts) };
    }
  } catch {
    value = DEFAULTS;
  }
  cache = { raw, value };
  return value;
}

export function usePosPrefs(): [PosPrefs, (patch: Partial<PosPrefs>) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    read,
    () => DEFAULTS,
  );
  const set = (patch: Partial<PosPrefs>) => {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch }));
    listeners.forEach((l) => l());
  };
  return [value, set];
}

// Các đơn máy này mở gần đây (thẻ trên thanh trên cùng, 1A.5.20)
const RECENT_KEY = "poscrm_pos_recent";
let recentCache: { raw: string | null; value: string[] } | null = null;
const recentListeners = new Set<() => void>();
const EMPTY: string[] = [];

function readRecent(): string[] {
  const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(RECENT_KEY);
  if (recentCache && recentCache.raw === raw) return recentCache.value;
  let value: string[] = EMPTY;
  try {
    value = raw ? (JSON.parse(raw) as string[]) : EMPTY;
  } catch {
    value = EMPTY;
  }
  recentCache = { raw, value };
  return value;
}

export function useRecentOrders(): [string[], (next: string[]) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      recentListeners.add(cb);
      return () => recentListeners.delete(cb);
    },
    readRecent,
    () => EMPTY,
  );
  const set = (next: string[]) => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, 30)));
    recentListeners.forEach((l) => l());
  };
  return [value, set];
}

// Thông báo từ bếp máy này đã mở xem (2.5.2, quyết định 65): chỉ giữ mã các thông báo còn trong danh sách
const SEEN_KEY = "poscrm_pos_notices_seen";
let seenCache: { raw: string | null; value: string[] } | null = null;
const seenListeners = new Set<() => void>();

function readSeen(): string[] {
  const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(SEEN_KEY);
  if (seenCache && seenCache.raw === raw) return seenCache.value;
  let value: string[] = EMPTY;
  try {
    value = raw ? (JSON.parse(raw) as string[]) : EMPTY;
  } catch {
    value = EMPTY;
  }
  seenCache = { raw, value };
  return value;
}

/** Đánh dấu đã xem; mã mới nhất đứng trước, giữ tối đa 100. */
export function markNoticesSeen(ids: string[]) {
  const before = readSeen();
  if (ids.every((id) => before.includes(id))) return;
  const next = [...new Set([...ids, ...before])].slice(0, 100);
  localStorage.setItem(SEEN_KEY, JSON.stringify(next));
  seenListeners.forEach((l) => l());
}

export function isNoticeSeen(id: string): boolean {
  return readSeen().includes(id);
}

export function useSeenNotices(): string[] {
  return useSyncExternalStore(
    (cb) => {
      seenListeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        seenListeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    readSeen,
    () => EMPTY,
  );
}
