"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T;
  onChange?: (v: T) => void;
  items: { value: T; label: string; href?: string; badge?: number | string }[];
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        // Ẩn thanh cuộn: gạch chân của tab đè lên viền 1px làm trình duyệt hiện thanh cuộn dọc thừa
        "flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]",
        className,
      )}
    >
      {items.map((it) => {
        const active = it.value === value;
        const cls = cn(
          "-mb-px flex items-center gap-2 border-b-2 px-3 py-3 text-[15px] font-semibold whitespace-nowrap",
          active
            ? "border-brand-700 text-brand-700"
            : "border-transparent text-subtle hover:text-ink",
        );
        const inner = (
          <>
            {it.label}
            {it.badge != null ? (
              <span className="rounded-full bg-sunk-2 px-1.5 text-xs text-muted">{it.badge}</span>
            ) : null}
          </>
        );
        return it.href ? (
          <Link key={it.value} href={it.href} role="tab" aria-selected={active} className={cls}>
            {inner}
          </Link>
        ) : (
          <button
            key={it.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange?.(it.value)}
            className={cls}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}

/** Nút lọc theo trạng thái (Tất cả, Đang dùng, Đã ngừng...). */
export function Pills<T extends string>({
  value,
  onChange,
  items,
  className,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string; count?: number }[];
  className?: string;
  size?: "md" | "lg";
}) {
  return (
    <div className={cn("ui-pills flex flex-wrap gap-2", className)}>
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(it.value)}
            className={cn(
              "inline-flex items-center gap-2 rounded-ctl border font-medium whitespace-nowrap transition-colors",
              size === "lg" ? "h-11 px-4 text-[15px]" : "h-9 px-3 text-[13px]",
              active
                ? "border-brand-700 bg-brand-700 text-white"
                : "border-line-2 bg-white text-ink hover:bg-sunk",
            )}
          >
            {it.label}
            {it.count != null ? (
              <span
                className={cn(
                  "num rounded px-1.5 text-xs font-medium",
                  active ? "bg-white/15 text-white" : "bg-sunk text-subtle",
                )}
              >
                {it.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
