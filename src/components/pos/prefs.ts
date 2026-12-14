"use client";

import { useSyncExternalStore } from "react";

// Tùy chọn hiển thị riêng từng máy thu ngân (1A.5.18), lưu trong trình duyệt.
export interface PosPrefs {
  menuSort: "popular" | "menu";
  showComboParts: boolean;
  tileSize: "sm" | "md" | "lg";
  jumpToMenu: boolean;
}

const KEY = "poscrm_pos_prefs";
const DEFAULTS: PosPrefs = {
  menuSort: "popular",
  showComboParts: true,
  tileSize: "md",
  jumpToMenu: true,
};
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: PosPrefs } | null = null;

function read(): PosPrefs {
  const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
  if (cache && cache.raw === raw) return cache.value;
  let value = DEFAULTS;
  try {
    value = raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<PosPrefs>) } : DEFAULTS;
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
