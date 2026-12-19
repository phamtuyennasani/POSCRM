import { formatDayKey } from "@/lib/format";
import type { Slip } from "@/modules/staff/payroll";

export function payPeriod({ start, end }: { start: string; end: string }) {
  return start === end ? formatDayKey(start) : formatDayKey(start) + " – " + formatDayKey(end);
}

export function paidWork(s: Pick<Slip, "basis" | "days" | "regular" | "shifts">) {
  switch (s.basis) {
    case "DAY":
      return s.days + " ngày";
    case "SHIFT":
      return s.shifts + " ca";
    case "FIXED":
      return "1 kỳ";
    case "HOUR": {
      const h = Math.floor(s.regular / 60),
        m = s.regular % 60;
      return h === 0 ? m + " phút" : h + " giờ" + (m ? " " + m + " phút" : "");
    }
  }
}
