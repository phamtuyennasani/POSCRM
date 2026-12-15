"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Input } from "./field";
import { cn } from "@/lib/cn";

// Ô nhập phần trăm, giữ được dấu thập phân khi đang gõ (7,5%). Giá trị trả về là phần vạn: 750.
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number;
  onChange: (bp: number) => void;
  max?: number; // phần vạn, mặc định 100%
};

const parse = (t: string) => {
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

export function PercentInput({ value, onChange, max = 10000, className, ...rest }: Props) {
  const [text, setText] = useState(value ? String(value / 100) : "");
  // Giá trị đổi từ ngoài (chọn mức có sẵn) thì hiện theo giá trị mới
  const shown = parse(text) === value ? text : value ? String(value / 100) : "";
  return (
    <div className="relative">
      <Input
        inputMode="decimal"
        className={cn("num pr-8 text-right", className)}
        value={shown.replace(".", ",")}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.,]/g, "").replace(",", ".");
          setText(t);
          onChange(Math.min(max, parse(t)));
        }}
        {...rest}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-subtle">
        %
      </span>
    </div>
  );
}
