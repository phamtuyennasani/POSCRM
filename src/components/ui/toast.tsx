"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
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
  const [brief, setBrief] = useState<{ slot: HTMLElement; item: ToastItem } | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const add = (t: ToastItem) => {
      // Đưa xác nhận nhanh vào chỗ dành sẵn, tránh che món hoặc nút thu tiền.
      // Lỗi, thông báo dài và hộp thoại vẫn cần hiển thị đủ nội dung.
      const slot = document.querySelector<HTMLElement>("[data-toast-slot]");
      if (
        slot &&
        t.kind === "success" &&
        !t.description &&
        !document.querySelector('[aria-modal="true"], [data-pay-root]')
      ) {
        window.clearTimeout(timer);
        setBrief({ slot, item: t });
        timer = window.setTimeout(() => setBrief(null), 3500);
        return;
      }
      setItems((list) => [...list.slice(-3), t]);
      setTimeout(
        () => setItems((list) => list.filter((x) => x.id !== t.id)),
        t.kind === "error" ? 7000 : 3500,
      );
    };
    listeners.add(add);
    return () => {
      window.clearTimeout(timer);
      listeners.delete(add);
    };
  }, []);
  return (
    <>
      {brief &&
        createPortal(
          <div className="animate-fade flex min-h-10 items-center gap-2 text-sm font-medium text-brand-800">
            <CheckCircle2 size={18} />
            <span>{brief.item.title}</span>
            <button
              type="button"
              aria-label="Đóng"
              className="ml-auto grid size-8 place-items-center rounded-lg text-subtle hover:bg-sunk"
              onClick={() => setBrief(null)}
            >
              <X size={16} />
            </button>
          </div>,
          brief.slot,
        )}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 left-4 z-[200] flex w-[360px] max-w-[calc(100vw-32px)] flex-col gap-2"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className={cn(
              "animate-pop flex items-start gap-3 rounded-[14px] border px-4 py-3 shadow-pop",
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
              className="pointer-events-auto grid size-7 shrink-0 place-items-center rounded-md text-subtle hover:bg-sunk hover:text-ink"
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
