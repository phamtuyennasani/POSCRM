"use client";

import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from "react";

export const ServerEventsEnabled = createContext(true);

// Nhận sự kiện tức thời từ máy chủ (0.7.2). Một kết nối SSE dùng chung cho cả tab,
// tự nối lại khi rớt mạng (thử lại sau 1, 2, 4... tối đa 15 giây).

export interface ServerEvent {
  type: string;
  data?: unknown;
  at?: string;
}

type Listener = (e: ServerEvent) => void;
type Status = "connecting" | "online" | "offline";

const listeners = new Set<Listener>();
const statusListeners = new Set<() => void>();
let source: EventSource | null = null;
let status: Status = "connecting";
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let refCount = 0;

function setStatus(s: Status) {
  if (status === s) return;
  status = s;
  statusListeners.forEach((l) => l());
}

function connect() {
  if (source || typeof window === "undefined") return;
  setStatus("connecting");
  const es = new EventSource("/api/events");
  source = es;
  es.addEventListener("session-revoked", () => {
    es.close();
    window.location.replace("/");
  });
  es.addEventListener("hello", (msg) => {
    retry = 0;
    setStatus("online");
    const data: unknown = JSON.parse(msg.data);
    listeners.forEach((l) => l({ type: "connection.restored", data }));
  });
  es.addEventListener("message", (msg) => {
    try {
      const e = JSON.parse((msg as MessageEvent).data) as ServerEvent;
      listeners.forEach((l) => l(e));
    } catch {
      /* bỏ qua sự kiện hỏng */
    }
  });
  es.onerror = () => {
    es.close();
    source = null;
    setStatus("offline");
    if (refCount > 0) {
      const delay = Math.min(15_000, 1000 * 2 ** retry);
      retry += 1;
      retryTimer = setTimeout(connect, delay);
    }
  };
}

function release() {
  refCount -= 1;
  if (refCount <= 0) {
    refCount = 0;
    if (retryTimer) clearTimeout(retryTimer);
    source?.close();
    source = null;
  }
}

/** Đăng ký nhận sự kiện. `types` rỗng là nhận mọi loại. */
export function useServerEvents(types: string[], handler: (e: ServerEvent) => void) {
  const enabled = useContext(ServerEventsEnabled);
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  const key = types.join(",");
  useEffect(() => {
    if (!enabled) return;
    const wanted = key ? key.split(",") : [];
    const l: Listener = (e) => {
      if (wanted.length === 0 || wanted.includes(e.type) || e.type === "connection.restored")
        ref.current(e);
    };
    listeners.add(l);
    refCount += 1;
    connect();
    return () => {
      listeners.delete(l);
      release();
    };
  }, [key, enabled]);
}

export function useConnectionStatus(): Status {
  return useSyncExternalStore(
    (cb) => {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },
    () => status,
    () => "connecting",
  );
}
