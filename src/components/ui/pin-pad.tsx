"use client";

import { useEffect } from "react";
import { Delete } from "lucide-react";
import { cn } from "@/lib/cn";
import { PIN_LENGTH } from "@/modules/auth/pin";

// Bàn phím số dùng chung: đăng nhập PIN, mở khóa màn hình, duyệt bằng PIN quản lý.
export function PinDots({
  length,
  filled,
  error,
}: {
  length: number;
  filled: number;
  error?: boolean;
}) {
  return (
    <div className="flex justify-center gap-3" aria-hidden>
      {Array.from({ length }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-[18px] w-[18px] rounded-full border-2",
            error ? "border-danger-700" : "border-brand-700",
            i < filled && (error ? "bg-danger-700" : "bg-brand-700"),
          )}
        />
      ))}
    </div>
  );
}

export function PinPad({
  value,
  onChange,
  onSubmit,
  maxLength = PIN_LENGTH,
  disabled,
  size = "md",
  keyboard = true,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: (v: string) => void;
  maxLength?: number;
  disabled?: boolean;
  size?: "md" | "lg";
  keyboard?: boolean;
}) {
  useEffect(() => {
    if (!keyboard || disabled) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        if (value.length < maxLength) onChange(value + e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        onChange(value.slice(0, -1));
      } else if (e.key === "Enter" && onSubmit) {
        e.preventDefault();
        onSubmit(value);
      } else if (e.key === "Escape") {
        onChange("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [value, onChange, onSubmit, maxLength, keyboard, disabled]);

  const key = cn(
    "flex items-center justify-center rounded-[12px] border border-line-2 bg-white font-semibold text-ink active:bg-sunk disabled:opacity-50",
    size === "lg" ? "h-[60px] w-[76px] text-[24px] short:h-[50px]" : "h-12 w-16 text-xl",
  );
  const press = (d: string) => value.length < maxLength && onChange(value + d);
  return (
    <div
      className="grid grid-cols-3 justify-center gap-2.5 short:gap-2"
      style={{ gridTemplateColumns: `repeat(3, ${size === "lg" ? 76 : 64}px)` }}
    >
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
        <button key={d} type="button" disabled={disabled} className={key} onClick={() => press(d)}>
          {d}
        </button>
      ))}
      <button
        type="button"
        disabled={disabled}
        className={cn(key, size === "lg" ? "text-[20px]" : "text-base")}
        onClick={() => onChange("")}
      >
        Xóa
      </button>
      <button type="button" disabled={disabled} className={key} onClick={() => press("0")}>
        0
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-label="Xóa một số"
        className={key}
        onClick={() => onChange(value.slice(0, -1))}
      >
        <Delete size={22} />
      </button>
    </div>
  );
}
