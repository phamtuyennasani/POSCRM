"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  className,
  dismissable = true,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  className?: string;
  dismissable?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const el = panel.current?.querySelector<HTMLElement>(
        "[data-autofocus], input, select, textarea, button:not([data-close])",
      );
      el?.focus();
    }, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissable) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, [open, onClose, dismissable]);

  if (!open || typeof document === "undefined") return null;
  const width = {
    sm: "max-w-[400px]",
    md: "max-w-[520px]",
    lg: "max-w-[720px]",
    xl: "max-w-[980px]",
    full: "max-w-[1240px]",
  }[size];
  return createPortal(
    <div
      className="animate-fade fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(12,32,24,0.42)] p-4"
      onMouseDown={(e) => e.target === e.currentTarget && dismissable && onClose()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        className={cn(
          "animate-pop flex max-h-[calc(100vh-32px)] w-full flex-col overflow-hidden rounded-[18px] bg-white shadow-pop",
          width,
          className,
        )}
      >
        {title ? (
          <div className="flex items-start gap-3 border-b border-line-soft px-5 py-4">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="text-[17px] font-bold">
                {title}
              </h2>
              {description ? <p className="mt-0.5 text-[13px] text-subtle">{description}</p> : null}
            </div>
            {dismissable ? (
              <button
                data-close
                aria-label="Đóng"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-sunk text-muted hover:bg-sunk-2"
              >
                <X size={16} />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft px-5 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
