"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { cn } from "@/lib/cn";

// Thông báo dùng chung (0.8.3): thành công màu xanh, lỗi màu đỏ, tự ẩn sau vài giây.
type ToastKind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
}

let counter = 0;
const listeners = new Set<(t: ToastItem) => void>();

function push(kind: ToastKind, title: string, description?: string) {
  const item = { id: ++counter, kind, title, description };
  listeners.forEach((l) => l(item));
}

export const toast = {
  success: (title: string, description?: string) => push("success", title, description),
  error: (title: string, description?: string) => push("error", title, description),
  info: (title: string, description?: string) => push("info", title, description),
};

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    const add = (t: ToastItem) => {
      setItems((list) => [...list.slice(-3), t]);
      setTimeout(
        () => setItems((list) => list.filter((x) => x.id !== t.id)),
        t.kind === "error" ? 7000 : 3500,
      );
    };
    listeners.add(add);
    return () => {
      listeners.delete(add);
    };
  }, []);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-[200] flex w-[360px] max-w-[calc(100vw-32px)] flex-col gap-2"
    >
      {items.map((t) => (
        <div
          key={t.id}
          className={cn(
            "animate-pop pointer-events-auto flex items-start gap-3 rounded-[14px] border px-4 py-3 shadow-pop",
            t.kind === "success" && "border-brand-200 bg-white",
            t.kind === "error" && "border-danger-100 bg-white",
            t.kind === "info" && "border-line bg-white",
          )}
        >
          <span
            className={cn(
              "mt-0.5",
              t.kind === "success"
                ? "text-brand-700"
                : t.kind === "error"
                  ? "text-danger-700"
                  : "text-info-700",
            )}
          >
            {t.kind === "success" ? (
              <CheckCircle2 size={18} />
            ) : t.kind === "error" ? (
              <AlertTriangle size={18} />
            ) : (
              <Info size={18} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{t.title}</div>
            {t.description ? (
              <div className="mt-0.5 text-[13px] text-subtle">{t.description}</div>
            ) : null}
          </div>
          <button
            aria-label="Đóng"
            onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))}
            className="text-faint hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
