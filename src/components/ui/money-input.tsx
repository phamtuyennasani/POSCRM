"use client";

import { forwardRef, type InputHTMLAttributes } from "react";
import { Input } from "./field";
import { cn } from "@/lib/cn";

// Ô nhập tiền: hiện dấu chấm ngăn cách hàng nghìn, trả về số đồng nguyên.
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number | null;
  onChange: (v: number | null) => void;
  suffix?: string;
};

export const MoneyInput = forwardRef<HTMLInputElement, Props>(function MoneyInput(
  { value, onChange, suffix = "đ", className, ...rest },
  ref,
) {
  return (
    <div className="relative">
      <Input
        ref={ref}
        inputMode="numeric"
        className={cn("num pr-8 text-right", className)}
        value={value === null || Number.isNaN(value) ? "" : value.toLocaleString("vi-VN")}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 12);
          onChange(digits ? Number(digits) : null);
        }}
        {...rest}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-subtle">
        {suffix}
      </span>
    </div>
  );
});
