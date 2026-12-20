"use client";
import { useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client/api";

// Khi đổi tuần hay mã hóa đơn, không hiển thị kết quả của yêu cầu cũ.
export function useDeskData<T>(url: string, revision: number) {
  const [result, set] = useState<{ url: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    const cancel = new AbortController();
    apiFetch<T>(url, { signal: cancel.signal })
      .then((data) => {
        if (!cancel.signal.aborted) set({ url, revision, data });
      })
      .catch((err) => {
        if (!cancel.signal.aborted) set({ url, revision, error: errorMessage(err) });
      });
    return () => cancel.abort();
  }, [url, revision]);
  return result?.url === url && result.revision === revision ? result : undefined;
}
