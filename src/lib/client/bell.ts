"use client";

import { useEffect, useSyncExternalStore } from "react";

export type BellTone = "one" | "three" | "loop";

// Chuông của màn bếp (2.3.9, quyết định 64) và thông báo trên thu ngân (2.5.2, quyết định 69).
// Trình duyệt chỉ cho phát âm thanh sau khi người dùng chạm vào trang, nên màn bếp có nút "Bật chuông";
// chạm bất kỳ đâu trên trang cũng bật được.

let ctx: AudioContext | null = null;
let unlocked = false;
const listeners = new Set<() => void>();

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

/** Gọi trong sự kiện chạm, bấm của người dùng. */
export async function unlockBell() {
  const a = audio();
  if (!a) return false;
  try {
    if (a.state !== "running") await a.resume();
  } catch {
    return false;
  }
  const ok = a.state === "running";
  if (ok !== unlocked) {
    unlocked = ok;
    listeners.forEach((l) => l());
  }
  return ok;
}

export function useBellUnlocked(): boolean {
  const v = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => unlocked,
    () => false,
  );
  // Chạm lần đầu vào trang thì bật luôn
  useEffect(() => {
    if (v) return;
    const onTouch = () => void unlockBell();
    window.addEventListener("pointerdown", onTouch, { once: true });
    return () => window.removeEventListener("pointerdown", onTouch);
  }, [v]);
  return v;
}

function beep(a: AudioContext, at: number, freq: number) {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.45, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
  osc.connect(gain).connect(a.destination);
  osc.start(at);
  osc.stop(at + 0.4);
}

/** Một tiếng cho "Một tiếng"; ba tiếng cho "Ba tiếng" và mỗi nhịp của "Lặp tới khi xem". */
export function ring(tone: BellTone) {
  const a = audio();
  if (!a || a.state !== "running") return;
  const t = a.currentTime + 0.02;
  if (tone === "one") {
    beep(a, t, 880);
    return;
  }
  beep(a, t, 880);
  beep(a, t + 0.45, 1100);
  beep(a, t + 0.9, 880);
}

/** Giữ màn hình sáng (2.3.9). Trình duyệt chỉ hỗ trợ trên localhost hoặc https; không có thì bỏ qua. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
        if (!alive) void lock.release();
      } catch {
        /* thiết bị không cho giữ sáng: bỏ qua */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [on]);
}
