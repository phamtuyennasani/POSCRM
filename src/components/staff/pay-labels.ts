import { formatDayKey, formatVnd } from "@/lib/format";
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

type PayLine = { summary: unknown; advance: number; net: number; paidAt: Date | null };

/** Cộng các dòng lương đưa vào: của một kỳ, hoặc kỳ mới nhất ở từng chi nhánh khi xem tất cả. */
export function payTotals(items: PayLine[]) {
  const total = { gross: 0, advance: 0, unpaid: 0, bonus: 0 };
  for (const i of items) {
    const s = i.summary as Slip;
    total.gross += s.gross;
    total.advance += i.advance;
    total.unpaid += i.paidAt ? 0 : i.net;
    total.bonus += s.commission + s.bonus;
  }
  return total;
}

/** Bốn ô số đầu trang Bảng lương. */
export function payStats(items: PayLine[]): [string, string][] {
  const t = payTotals(items);
  return [
    ["Tổng chi phí lương", formatVnd(t.gross)],
    ["Đã ứng", formatVnd(t.advance)],
    ["Còn phải trả", formatVnd(t.unpaid)],
    ["Hoa hồng, thưởng", formatVnd(t.bonus)],
  ];
}
