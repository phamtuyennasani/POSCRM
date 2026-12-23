"use client";

import { DateInput } from "@/components/admin/date-input";
import { useEffect, useState } from "react";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useApi } from "@/lib/client/use-api";
import { formatDayKey } from "@/lib/format";
import {
  MAX_PERIOD_DAYS,
  PERIOD_LABEL,
  PERIOD_PRESETS,
  periodDays,
  presetOf,
  presetPeriod,
  type Period,
  type PeriodPreset,
} from "@/modules/reports/ops-shared";

export const periodText = (p: Period) =>
  p.from === p.to
    ? `Ngày bán hàng ${formatDayKey(p.from)}`
    : `Ngày bán hàng ${formatDayKey(p.from)} – ${formatDayKey(p.to)}`;

/**
 * Ghi tham số lên địa chỉ trang, giữ nguyên các tham số khác (bộ lọc chi nhánh ?cn=). Giá trị null là bỏ tham
 * số đó. Nhờ vậy đổi bộ lọc chi nhánh hay mở trang khác rồi quay lại vẫn đúng kỳ, đúng ngày đang xem.
 */
export function replaceQuery(values: Record<string, string | null>) {
  const q = new URLSearchParams(window.location.search);
  for (const [name, value] of Object.entries(values))
    if (value == null) q.delete(name);
    else q.set(name, value);
  window.history.replaceState(null, "", q.size ? `?${q}` : window.location.pathname);
}

/**
 * Tải một báo cáo vận hành (2.10) theo kỳ, của chi nhánh đang lọc hoặc gộp mọi chi nhánh. Kỳ ghi lên địa chỉ
 * trang để mở hóa đơn xong quay lại vẫn đúng kỳ đang xem. `loading` là đang hiện số của kỳ trước trong lúc chờ
 * kỳ mới.
 */
export function usePeriodReport<T extends Period>(
  api: string,
  today: string,
  initial: Period | null,
  events: string[] = [],
) {
  const [period, setPeriod] = useState<Period>(initial ?? { from: today, to: today });
  const [preset, setPreset] = useState<PeriodPreset>(() => presetOf(period, today));
  const { data, error } = useApi<T>(`${api}?${new URLSearchParams({ ...period })}`, events);
  useEffect(() => {
    if (error) toast.error("Không tải được báo cáo", error);
  }, [error]);
  function change(p: PeriodPreset, next: Period) {
    setPreset(p);
    setPeriod(next);
    replaceQuery({ tu: next.from, den: next.to });
  }
  return {
    period,
    preset,
    change,
    data,
    error,
    loading: !!data && !error && (data.from !== period.from || data.to !== period.to),
    exportHref: `${api}?${new URLSearchParams({ ...period, export: "xlsx" })}`,
  };
}

/** Hàng chọn kỳ: nút chọn nhanh, hoặc từ ngày đến ngày. */
export function PeriodBar({
  period,
  preset,
  today,
  onChange,
}: {
  period: Period;
  preset: PeriodPreset;
  today: string;
  onChange: (preset: PeriodPreset, period: Period) => void;
}) {
  function setDay(side: keyof Period, day: string) {
    if (!day) return;
    // Chọn ngày đầu sau ngày cuối (hoặc ngược lại) thì lấy luôn một ngày đó
    const next = { ...period, [side]: day };
    if (next.from > next.to) next[side === "from" ? "to" : "from"] = day;
    if (periodDays(next) > MAX_PERIOD_DAYS) {
      toast.error("Kỳ quá dài", "Chọn tối đa một năm.");
      return;
    }
    onChange("custom", next);
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden">
      <Pills
        value={preset}
        onChange={(p) => onChange(p, p === "custom" ? period : presetPeriod(p, today))}
        items={PERIOD_PRESETS.map((p) => ({ value: p, label: PERIOD_LABEL[p] }))}
      />
      {preset === "custom" ? (
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <DateInput
            required
            value={period.from}
            max={today}
            onChange={(v) => setDay("from", v)}
            className="w-40"
            aria-label="Từ ngày"
          />
          <span className="text-subtle">đến</span>
          <DateInput
            required
            value={period.to}
            max={today}
            onChange={(v) => setDay("to", v)}
            className="w-40"
            aria-label="Đến ngày"
          />
        </span>
      ) : (
        <span className="text-[13px] text-subtle" data-testid="ky-bao-cao">
          {periodText(period)}
        </span>
      )}
    </div>
  );
}

export { ExportLink } from "@/components/admin/export-link";
