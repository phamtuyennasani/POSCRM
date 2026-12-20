"use client";

import { useSyncExternalStore } from "react";
import type { BellTone } from "@/lib/client/bell";

// Cài đặt riêng từng màn bếp (2.3.9, quyết định 60), lưu trong trình duyệt của thiết bị.
export type KitchenView = "table" | "priority" | "item";
export type KitchenFont = "md" | "lg" | "xl";
export type KitchenTone = BellTone;

export interface KitchenPrefs {
  name: string;
  /** Khu chế biến hiện trên màn này; rỗng là mọi khu */
  zones: string[];
  font: KitchenFont;
  awake: boolean;
  yellow: number;
  red: number;
  bell: boolean;
  tone: KitchenTone;
  notices: boolean;
  remind: boolean;
  view: KitchenView;
  ready: boolean;
}

export const KITCHEN_DEFAULTS: KitchenPrefs = {
  name: "",
  zones: [],
  font: "lg",
  awake: true,
  yellow: 10,
  red: 20,
  bell: true,
  tone: "three",
  notices: true,
  remind: true,
  view: "table",
  ready: true,
};

export const FONT_PX: Record<KitchenFont, number> = { md: 15, lg: 17, xl: 20 };

const KEY = "poscrm_kitchen_prefs";
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: KitchenPrefs } | null = null;

function read(branchId: string): KitchenPrefs {
  const raw =
    typeof localStorage === "undefined"
      ? null
      : (localStorage.getItem(KEY + ":" + branchId) ?? localStorage.getItem(KEY));
  if (cache && cache.raw === raw) return cache.value;
  let value = KITCHEN_DEFAULTS;
  try {
    value = raw ? { ...KITCHEN_DEFAULTS, ...(JSON.parse(raw) as Partial<KitchenPrefs>) } : value;
  } catch {
    value = KITCHEN_DEFAULTS;
  }
  cache = { raw, value };
  return value;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function saveKitchenPrefs(branchId: string, next: KitchenPrefs) {
  localStorage.setItem(KEY + ":" + branchId, JSON.stringify(next));
  listeners.forEach((l) => l());
}

/** Đọc cài đặt; `ready` false khi đang dựng trên máy chủ (chưa đọc được trình duyệt). */
export function useKitchenPrefs(branchId: string): { prefs: KitchenPrefs; loaded: boolean } {
  const value = useSyncExternalStore(
    subscribe,
    () => read(branchId),
    () => null,
  );
  return { prefs: value ?? KITCHEN_DEFAULTS, loaded: value !== null };
}

// Báo hủy, báo chuyển bàn bếp đã bấm "Đã xem" trên máy này (quyết định 61)
const SEEN_KEY = "poscrm_kitchen_seen";
const seenListeners = new Set<() => void>();
let seenCache: { raw: string | null; value: Record<string, number> } | null = null;
const NO_SEEN: Record<string, number> = {};

function readSeen(): Record<string, number> {
  const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(SEEN_KEY);
  if (seenCache && seenCache.raw === raw) return seenCache.value;
  let value = NO_SEEN;
  try {
    value = raw ? (JSON.parse(raw) as Record<string, number>) : NO_SEEN;
  } catch {
    value = NO_SEEN;
  }
  seenCache = { raw, value };
  return value;
}

export function useSeen(): [Record<string, number>, (ids: string[]) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      seenListeners.add(cb);
      return () => seenListeners.delete(cb);
    },
    readSeen,
    () => NO_SEEN,
  );
  const mark = (ids: string[]) => {
    const now = Date.now();
    const next: Record<string, number> = {};
    // Chỉ giữ một ngày để không phình bộ nhớ trình duyệt
    for (const [k, t] of Object.entries(readSeen())) if (now - t < 86_400_000) next[k] = t;
    ids.forEach((id) => (next[id] = now));
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    seenListeners.forEach((l) => l());
  };
  return [value, mark];
}
