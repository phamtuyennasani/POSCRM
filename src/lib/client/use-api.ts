"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage } from "./api";
import { useServerEvents } from "./events";

/**
 * Tải dữ liệu từ API cho một màn hình, tự tải lại khi máy chủ báo sự kiện liên quan
 * (ví dụ "queue.changed") hoặc khi gọi reload(). url = null thì chưa tải.
 */
export function useApi<T>(url: string | null, events: string[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    apiFetch<T>(url)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [url, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  useServerEvents(events.length ? events : ["__none__"], reload);
  return { data, error, reload, setData };
}
