"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

// Nút chọn dạng viên: chọn một (Chips) hoặc chọn nhiều (MultiChips). Đủ to cho màn cảm ứng.
const base =
  "inline-flex h-10 items-center gap-1.5 rounded-[11px] border px-3.5 text-sm font-semibold whitespace-nowrap transition-colors disabled:opacity-50";

export function Chips<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: ReactNode }[];
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          aria-pressed={it.value === value}
          onClick={() => onChange(it.value)}
          className={cn(
            base,
            it.value === value
              ? "border-brand-700 bg-brand-50 text-brand-700"
              : "border-line-2 bg-white text-ink-2 hover:bg-sunk",
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function MultiChips({
  value,
  onChange,
  items,
  className,
  empty,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  items: { value: string; label: ReactNode }[];
  className?: string;
  empty?: ReactNode;
}) {
  if (items.length === 0)
    return <p className="text-sm text-subtle">{empty ?? "Chưa có mục nào"}</p>;
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {items.map((it) => {
        const on = value.includes(it.value);
        return (
          <button
            key={it.value}
            type="button"
            aria-pressed={on}
            onClick={() =>
              onChange(on ? value.filter((v) => v !== it.value) : [...value, it.value])
            }
            className={cn(
              base,
              on
                ? "border-brand-700 bg-brand-50 text-brand-700"
                : "border-line-2 bg-white text-ink-2 hover:bg-sunk",
            )}
          >
            {on ? <Check size={15} /> : null}
            {it.label}
          </button>
        );
      })}
    </div>
  );
}
