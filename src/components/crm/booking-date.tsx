import { DatePicker } from "@/components/ui/date-picker";

/** Ngày, hoặc ngày giờ, của lịch hẹn. `compact` là ô không viền nằm giữa hai nút lùi và tới. */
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
  return (
    <DatePicker
      aria-label={label}
      withTime={withTime}
      value={value}
      onChange={onChange}
      required
      className={compact ? "h-full flex-1" : undefined}
      inputClassName={
        compact
          ? "border-0 bg-transparent px-1 text-center font-semibold hover:bg-soft min-[380px]:px-7"
          : undefined
      }
      iconClassName={compact ? "right-2 hidden text-subtle min-[380px]:block" : undefined}
    />
  );
}
