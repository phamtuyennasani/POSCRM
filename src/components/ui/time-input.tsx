"use client";

import { useEffect, useRef } from "react";
import { Clock3 } from "lucide-react";
import { cn } from "@/lib/cn";
import { readTime } from "@/lib/date-text";
import { Button } from "./button";
import { PickerBox, type PickerProps } from "./picker-box";

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
// Danh sách đi từng 5 phút cho dễ chạm; phút lẻ thì gõ vào ô.
const MINUTES = HOURS.slice(0, 12).map((_, i) => String(i * 5).padStart(2, "0"));

/** Hai cột giờ và phút, dùng chung cho ô giờ và ô ngày giờ. */
export function TimeLists({
  time,
  pick,
  className,
}: {
  time: string;
  pick: (time: string, done: boolean) => void;
  className?: string;
}) {
  const [hour = "", minute = ""] = time.split(":");
  const minutes = minute && !MINUTES.includes(minute) ? [...MINUTES, minute].sort() : MINUTES;
  return (
    <div className={cn("flex gap-1", className)}>
      <TimeList
        label="Giờ"
        items={HOURS}
        value={hour}
        // Chưa chọn thì mở từ 8 giờ sáng, đỡ phải cuộn qua giờ đêm.
        start="08"
        pick={(h) => pick(`${h}:${minute || "00"}`, false)}
      />
      <TimeList
        label="Phút"
        items={minutes}
        value={minute}
        start="00"
        disabled={!hour}
        pick={(m) => pick(`${hour}:${m}`, true)}
      />
    </div>
  );
}

function TimeList({
  label,
  items,
  value,
  start,
  disabled,
  pick,
}: {
  label: string;
  items: string[];
  value: string;
  start: string;
  disabled?: boolean;
  pick: (item: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const active = value || start;
  useEffect(() => {
    const item = list.current?.querySelector<HTMLElement>('[tabindex="0"]');
    if (!list.current || !item) return;
    // Chỉ cuộn trong cột này; scrollIntoView sẽ kéo cả trang phía sau. Cuộn chẵn hàng để hai cột thẳng nhau.
    const row = item.offsetHeight;
    const above = Math.floor((list.current.clientHeight / row - 1) / 2);
    list.current.scrollTop = item.offsetTop - above * row;
  }, [active]);
  return (
    <div className="flex min-h-0 min-w-14 flex-1 flex-col">
      <span aria-hidden className="grid h-8 shrink-0 place-items-center text-xs text-subtle">
        {label}
      </span>
      <div
        ref={list}
        role="listbox"
        aria-label={label}
        className="thin-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
        onKeyDown={(e) => {
          if (!(e.target instanceof HTMLElement)) return;
          const now = e.target;
          const to = {
            ArrowDown: now.nextElementSibling,
            ArrowUp: now.previousElementSibling,
            Home: now.parentElement?.firstElementChild,
            End: now.parentElement?.lastElementChild,
            ArrowRight: side(e.currentTarget, 1),
            ArrowLeft: side(e.currentTarget, -1),
          }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          if (to instanceof HTMLElement) to.focus();
        }}
      >
        {items.map((item) => (
          <button
            key={item}
            type="button"
            role="option"
            aria-selected={item === value}
            tabIndex={item === active ? 0 : -1}
            disabled={disabled}
            onClick={() => pick(item)}
            className="num grid h-10 w-full place-items-center rounded-ctl hover:bg-sunk focus-visible:-outline-offset-2 disabled:text-faint disabled:opacity-50 aria-selected:bg-brand-700 aria-selected:font-semibold aria-selected:text-white"
          >
            {item}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Mục đang chọn ở cột bên cạnh. */
function side(list: HTMLElement, step: 1 | -1) {
  const lists = list.parentElement?.parentElement?.querySelectorAll('[role="listbox"]') ?? [];
  const next = [...lists][[...lists].indexOf(list) + step];
  return next?.querySelector('[tabindex="0"]:not(:disabled)') ?? null;
}

/** Ô giờ 24 tiếng, giá trị "08:30". Cùng cỡ và cách dùng với ô ngày. */
export function TimeInput({ placeholder = "Chọn giờ", ...props }: PickerProps) {
  return (
    <PickerBox
      {...props}
      placeholder={placeholder}
      icon={Clock3}
      panelLabel="Chọn giờ"
      wrongText="Giờ chưa đúng. Gõ như 08:30."
      format={(value) => value.slice(0, 5)}
      read={readTime}
    >
      {({ value, take }) => (
        <>
          <TimeLists time={value} pick={take} className="h-68 w-36" />
          {!props.required && value ? (
            <Button variant="ghost" className="mt-2 w-full" onClick={() => take("", true)}>
              Xóa
            </Button>
          ) : null}
        </>
      )}
    </PickerBox>
  );
}
