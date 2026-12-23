"use client";

import { useEffectEvent, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

const tabbable = 'a[href],button,input:not([type="hidden"]),select,textarea,[tabindex],summary';

function topModal() {
  const layers = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
  return layers.item(layers.length - 1);
}

/** Giữ Tab và Esc ở lớp trên cùng, kể cả khi chồng hộp duyệt PIN lên màn thu tiền. */
export function useModalFocus(open: boolean, onEscape?: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement>(null);
  const close = useEffectEvent(() => onEscape?.());

  useLayoutEffect(() => {
    const root = panel.current;
    if (!open || !root) return;
    // Nhớ nút đã mở hộp để trả tiêu điểm khi đóng. Next.js bản lập trình chạy hiệu ứng này hai lần;
    // nếu nút đang tắt tạm để chống bấm đúp thì lần hai tiêu điểm đã ở trong hộp, vẫn giữ nút cũ.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && !root.contains(focused)) opener.current = focused;
    const prev = opener.current;
    const active = () => topModal() === root;
    const onKey = (e: KeyboardEvent) => {
      if (!active() || e.isComposing) return;
      // Khi mở base-select, phím đi tới option. Để trình duyệt xử lý trước
      // khi Esc hoặc phím tắt của màn thu tiền tác động tới lớp bên dưới.
      if (e.target instanceof HTMLOptionElement) {
        e.stopImmediatePropagation();
        return;
      }
      // Bảng chọn ngày giờ mở chồng lên hộp tự giữ Tab và Esc của nó.
      const picker = root.querySelector("[data-picker]");
      if (picker && (e.key === "Escape" || picker.contains(e.target as Node))) return;
      if (e.key === "Escape" && !root.hasAttribute("data-pay-root")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) close();
        return;
      }
      if (e.key !== "Tab") return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(tabbable)).filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(":disabled") &&
          !el.closest("[inert], [data-picker]") &&
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== "hidden",
      );
      const first = items[0] ?? root;
      const last = items.at(-1) ?? root;
      const current = document.activeElement;
      if (
        !current ||
        !items.includes(current as HTMLElement) ||
        current === (e.shiftKey ? first : last)
      ) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };

    // Chỉ đặt tiêu điểm khi mở. Làm mới đơn và nhập liệu không được kéo về ô đầu.
    if (active() && !root.contains(focused)) {
      const focus = root.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)") ?? root;
      focus.focus({ preventScroll: true });
    }
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (prev?.isConnected && (!topModal() || active() || topModal()?.contains(prev))) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open]);
  return panel;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  actions,
  flush = false,
  children,
  footer,
  size = "md",
  className,
  dismissable = true,
  placement = "center",
  label,
  role = "dialog",
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  flush?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  className?: string;
  dismissable?: boolean;
  placement?: "center" | "right" | "bottom";
  label?: string;
  role?: "dialog" | "alertdialog";
}) {
  const panel = useModalFocus(open, dismissable ? onClose : undefined);
  const titleId = useId();
  const descriptionId = useId();

  if (!open || typeof document === "undefined") return null;
  const width = {
    sm: "max-w-[412px]",
    md: "max-w-[536px]",
    lg: "max-w-[736px]",
    xl: "max-w-[992px]",
    full: "max-w-[1240px]",
  }[size];

  return createPortal(
    <div
      className={cn(
        "animate-fade fixed inset-0 z-[100] flex h-dvh bg-[rgb(12_32_26/0.40)]",
        placement === "center" && "items-center justify-center p-2 sm:p-4",
        placement === "right" && "justify-end",
        placement === "bottom" && "items-end justify-center",
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget && dismissable && topModal() === panel.current) onClose();
      }}
    >
      <div
        ref={panel}
        role={role}
        tabIndex={-1}
        aria-modal="true"
        aria-label={label}
        aria-labelledby={!label && title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        className={cn(
          "dialog-panel animate-pop flex max-h-full min-w-0 flex-col overflow-hidden bg-white text-ink shadow-pop outline-none",
          "w-full",
          width,
          placement === "center" && "rounded-2xl",
          placement === "right" && "h-full sm:rounded-l-2xl",
          placement === "bottom" && "max-h-[94dvh] rounded-t-2xl",
          className,
        )}
      >
        {title ? (
          <div className="dialog-head thin-scroll flex shrink-0 items-center gap-2 border-b border-line-soft">
            <div className="min-w-0 flex-1 self-center wrap-anywhere">
              <h2 id={titleId} className="text-lg leading-6 font-semibold text-balance">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="mt-1 text-[13px] leading-5 text-subtle">
                  {description}
                </p>
              ) : null}
            </div>
            {actions}
            {dismissable ? (
              <button
                type="button"
                data-close
                aria-label="Đóng"
                onClick={onClose}
                className="grid size-10 shrink-0 place-items-center rounded-ctl text-subtle hover:bg-sunk hover:text-ink pointer-coarse:size-11"
              >
                <X size={20} aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}
        <div
          data-flush={flush || undefined}
          className="dialog-body thin-scroll min-h-0 flex-1 overflow-auto overscroll-contain wrap-anywhere"
        >
          {children}
        </div>
        {footer ? (
          <div className="dialog-foot flex shrink-0 flex-wrap items-stretch justify-end gap-2 border-t border-line bg-soft">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
