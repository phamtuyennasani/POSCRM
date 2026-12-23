"use client";

import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "./api";
import { useBranchApi } from "./branch-scope";
import { useServerEvents } from "./events";

/**
 * Tải dữ liệu từ API cho một màn hình, tự tải lại khi máy chủ báo sự kiện liên quan
 * (ví dụ "queue.changed") hoặc khi gọi reload(). url = null thì chưa tải. Chi nhánh lấy theo khối đang chứa
 * component; `branch` chỉ dùng cho phần nằm ngoài trang (thanh cảnh báo).
 */
export function useApi<T>(url: string | null, events: string[] = [], branch?: string) {
  const api = useBranchApi();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    api<T>(url, { branch })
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
  }, [api, url, tick, branch]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  useServerEvents(events.length ? events : ["__none__"], reload);
  return { data, error, reload, setData };
}
