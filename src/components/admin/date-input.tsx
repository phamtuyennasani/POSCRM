"use client";

import { useState, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { formatDayKey } from "@/lib/format";
import { Input } from "@/components/ui/field";
import { CalendarDays } from "lucide-react";

type DateInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue"
> & { value?: string; defaultValue?: string };

/** Hiển thị ngày theo dd/mm/yyyy khi xem. Khi nhập vẫn dùng lịch, phím và kiểm tra min/max của thiết bị. */
export function DateInput({ className, value, defaultValue, onChange, ...props }: DateInputProps) {
  const [draft, setDraft] = useState(defaultValue);
  const day = value ?? draft;
  return (
    <span
      className={cn(
        "relative inline-flex h-10 w-full min-w-0 max-w-full items-center rounded-ctl",
        className,
      )}
    >
      <Input
        {...props}
        type="date"
        lang="vi"
        className="peer h-full"
        value={value}
        defaultValue={defaultValue}
        onChange={(e) => {
          if (value === undefined) setDraft(e.currentTarget.value);
          onChange?.(e);
        }}
      />
      <span
        aria-hidden
        className={cn(
          "num pointer-events-none absolute inset-px flex items-center justify-between gap-1 rounded-[calc(var(--radius-ctl)-1px)] bg-white px-3 text-sm font-normal peer-focus:invisible peer-disabled:bg-sunk peer-disabled:text-faint",
          !day && "text-subtle",
        )}
      >
        {day ? formatDayKey(day) : "Chọn ngày"}
        <CalendarDays aria-hidden size={17} className="shrink-0 text-brand-700" />
      </span>
    </span>
  );
}
