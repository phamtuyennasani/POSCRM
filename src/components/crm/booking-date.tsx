import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDayKey } from "@/lib/format";

/** Dùng định dạng của quán khi xem, giữ bộ chọn và cách nhập bàn phím của thiết bị. */
export function BookingDate({
  value,
  onChange,
  label,
  withTime = false,
  compact = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  withTime?: boolean;
  compact?: boolean;
}) {
  const [day, time] = value.split("T");
  return (
    <span
      className={cn(
        "relative flex min-w-0 items-center rounded-ctl text-sm has-focus-visible:ring-2 has-focus-visible:ring-brand-100",
        compact
          ? "h-full flex-1 justify-center hover:bg-soft"
          : "h-10 w-full justify-between border border-line-2 bg-white px-3 has-focus-visible:border-brand-700",
      )}
    >
      <input
        aria-label={label}
        type={withTime ? "datetime-local" : "date"}
        value={value}
        lang="vi"
        onChange={(e) => onChange(e.currentTarget.value)}
        onClick={(e) => {
          if (e.isTrusted && navigator.userActivation?.isActive) e.currentTarget.showPicker?.();
        }}
        className="peer absolute inset-0 h-full w-full cursor-pointer rounded-[inherit] bg-white px-2 opacity-0 outline-none focus-visible:opacity-100"
      />
      <span
        aria-hidden
        className={cn(
          "num pointer-events-none flex items-center gap-2 peer-focus-visible:invisible",
          compact ? "font-semibold" : "w-full flex-row-reverse justify-between",
        )}
      >
        <CalendarDays
          size={17}
          className={compact ? "hidden text-subtle min-[380px]:block" : "text-brand-700"}
        />
        {day ? formatDayKey(day) + (time ? " · " + time.slice(0, 5) : "") : "Chọn ngày giờ"}
      </span>
    </span>
  );
}
