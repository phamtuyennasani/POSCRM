"use client";

import { useState } from "react";
import { DayPicker, type ChevronProps, type DropdownProps } from "react-day-picker";
import { vi } from "react-day-picker/locale/vi";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { businessDay } from "@/lib/business-day";
import {
  dateToDay,
  dayTimeText,
  dayToDate,
  inRange,
  readDay,
  readDayTime,
  todayWithin,
} from "@/lib/date-text";
import { Button } from "./button";
import { PickerBox, type PickerProps, type PickerTools } from "./picker-box";
import { TimeLists } from "./time-input";

export type DatePickerProps = PickerProps & { min?: string; max?: string };

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
/** Sinh nhật khách lùi về tới năm này; các năm sau đủ cho lịch hẹn và hợp đồng. */
const OLDEST_YEAR = 1920;
const YEARS_AHEAD = 10;

/** Hôm nay theo giờ Việt Nam, kể cả khi máy đang để múi giờ khác. */
const vietnamToday = () => businessDay(new Date(), "00:00");
const thisYear = () => Number(vietnamToday().slice(0, 4));

/** Ô ngày của cả hệ thống. Giá trị "2026-12-23", có `withTime` thì "2026-12-23T19:30". */
export function DatePicker({
  min,
  max,
  withTime = false,
  placeholder = withTime ? "Chọn ngày giờ" : "Chọn ngày",
  ...props
}: DatePickerProps & { withTime?: boolean }) {
  return (
    <PickerBox
      {...props}
      placeholder={placeholder}
      icon={CalendarDays}
      panelLabel={withTime ? "Chọn ngày giờ" : "Chọn ngày"}
      wrongText={`Ngày chưa đúng. Gõ như 23/12/2026${withTime ? " 19:30" : ""}.`}
      format={dayTimeText}
      read={(text, current) =>
        withTime ? readDayTime(text, thisYear(), current.split("T")[1]) : readDay(text, thisYear())
      }
      check={(value) => (inRange(value, min, max) ? "" : rangeText(min, max))}
    >
      {(tools) => (
        <Calendar {...tools} min={min} max={max} withTime={withTime} required={props.required} />
      )}
    </PickerBox>
  );
}

function rangeText(min?: string, max?: string) {
  if (min && max) return `Chọn từ ${dayTimeText(min)} đến ${dayTimeText(max)}.`;
  return min ? `Chọn từ ${dayTimeText(min)} trở đi.` : `Chọn không quá ${dayTimeText(max ?? "")}.`;
}

function Calendar({
  value,
  day: held,
  take,
  hold,
  close,
  min,
  max,
  withTime,
  required,
}: PickerTools & { min?: string; max?: string; withTime: boolean; required?: boolean }) {
  const [real] = useState(vietnamToday);
  const today = todayWithin(real, min, max);
  const day = value.slice(0, 10) || held;
  const time = value.slice(11);
  const first = min?.slice(0, 10) ?? `${OLDEST_YEAR}-01-01`;
  const last = max?.slice(0, 10) ?? `${Number(real.slice(0, 4)) + YEARS_AHEAD}-12-31`;

  const [month, setMonth] = useState(() => dayToDate(day || today || last));
  const [shown, setShown] = useState(day);
  if (shown !== day) {
    // Gõ ngày khi lịch đang mở thì lịch lật theo.
    setShown(day);
    if (day) setMonth(dayToDate(day));
  }

  function pickDay(next: string) {
    if (!withTime) take(next, true);
    else if (time) take(`${next}T${time}`, false);
    else hold(dayTimeText(next));
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
        <DayPicker
          mode="single"
          required
          selected={day ? dayToDate(day) : undefined}
          onSelect={(_, picked) => pickDay(dateToDay(picked))}
          month={month}
          onMonthChange={setMonth}
          // Ngày đang lưu có thể nằm ngoài khoảng cho chọn, lịch vẫn phải mở tới được.
          startMonth={dayToDate(day && day < first ? day : first)}
          endMonth={dayToDate(day > last ? day : last)}
          disabled={[
            ...(min ? [{ before: dayToDate(min.slice(0, 10)) }] : []),
            ...(max ? [{ after: dayToDate(max.slice(0, 10)) }] : []),
          ]}
          today={dayToDate(today ?? real)}
          locale={vi}
          captionLayout="dropdown"
          navLayout="around"
          showOutsideDays
          fixedWeeks
          formatters={formatters}
          components={components}
          classNames={classNames}
        />
        {withTime ? (
          <TimeLists
            time={time}
            pick={(next, done) => take(`${day || (today ?? first)}T${next}`, done)}
            className="h-[157px] border-t border-line-soft pt-1 sm:h-78 sm:w-32 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-3"
          />
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-2">
        <Button variant="ghost" disabled={!today} onClick={() => today && pickDay(today)}>
          Hôm nay
        </Button>
        {!required && (value || held) ? (
          <Button variant="ghost" onClick={() => take("", true)}>
            Xóa
          </Button>
        ) : null}
        {withTime ? (
          <Button variant="primary" onClick={close}>
            Xong
          </Button>
        ) : null}
      </div>
    </div>
  );
}

const formatters = {
  formatWeekdayName: (date: Date) => WEEKDAYS[date.getDay()],
  formatMonthDropdown: (date: Date) => `Tháng ${date.getMonth() + 1}`,
};

const components = {
  Chevron: ({ orientation }: ChevronProps) =>
    orientation === "left" ? (
      <ChevronLeft size={18} aria-hidden />
    ) : (
      <ChevronRight size={18} aria-hidden />
    ),
  Dropdown: ({ options, className, ...rest }: DropdownProps) => (
    <select {...rest} className={className}>
      {options?.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  ),
};

const arrow =
  "grid size-10 place-items-center rounded-ctl text-ink-2 hover:bg-sunk aria-disabled:pointer-events-none aria-disabled:opacity-40";
const dropdown =
  "h-10 min-w-0 rounded-ctl border border-transparent bg-white pr-8 pl-2 text-base font-semibold hover:bg-sunk sm:text-sm";

const classNames = {
  root: "w-70 shrink-0",
  // Luôn chừa đủ sáu hàng để bảng không nhảy cỡ khi lật tháng, kể cả tháng cuối cùng được chọn.
  month: "grid min-h-78 grid-cols-[2.5rem_1fr_2.5rem] content-start items-center",
  month_caption: "min-w-0",
  dropdowns: "flex items-center justify-center",
  months_dropdown: dropdown,
  years_dropdown: `${dropdown} num`,
  button_previous: arrow,
  button_next: arrow,
  month_grid: "col-span-3 w-full table-fixed border-collapse",
  weekday: "h-8 p-0 text-center text-xs font-medium text-subtle",
  day: "num p-0 text-center",
  day_button:
    "grid size-10 place-items-center rounded-ctl hover:bg-sunk focus-visible:-outline-offset-2 disabled:pointer-events-none",
  today:
    "[&>button]:font-semibold [&>button]:text-brand-700 [&>button]:ring-1 [&>button]:ring-brand-600 [&>button]:ring-inset",
  outside: "[&>button]:text-faint",
  disabled: "[&>button]:text-faint [&>button]:opacity-40",
  selected:
    "[&>button]:bg-brand-700! [&>button]:font-semibold [&>button]:text-white! [&>button]:ring-0",
};
