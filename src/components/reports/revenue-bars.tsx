"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDayKey, formatMoney } from "@/lib/format";

// Doanh thu 14 ngày bán hàng (1B.5.4): một chuỗi số liệu, cột mảnh bo đầu 4px, lưới mảnh,
// nhãn chỉ ở ngày cao nhất và hôm nay; rê chuột hoặc dùng phím Tab để xem từng ngày.

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

function weekday(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Bước lưới tròn số: 1, 2, 5 × 10^n. */
function niceStep(max: number) {
  const raw = max / 3;
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? p * 10;
}

function short(v: number) {
  if (v >= 1_000_000)
    return `${(v / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}tr`;
  if (v >= 1000) return `${Math.round(v / 1000)}k`;
  return String(v);
}

export function RevenueBars({
  data,
}: {
  data: { day: string; revenue: number; receipts: number; partial: boolean }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.revenue), 1);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).reverse();
  const peak = data.reduce((best, d, i) => (d.revenue > data[best].revenue ? i : best), 0);
  const PLOT = 180;

  return (
    <div>
      <div className="relative" style={{ height: PLOT + 28 }}>
        {/* Lưới ngang mảnh, nhãn trục bên trái */}
        <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: PLOT }}>
          {ticks.map((t) => (
            <div
              key={t}
              className="absolute inset-x-0 flex items-center gap-2"
              style={{ top: PLOT - (t / top) * PLOT }}
            >
              <span className="num w-9 -translate-y-1/2 text-right text-[11px] text-subtle">
                {short(t)}
              </span>
              <span
                className={cn(
                  "h-px flex-1 -translate-y-1/2",
                  t === 0 ? "bg-line-2" : "bg-line-soft",
                )}
              />
            </div>
          ))}
        </div>
        <div className="absolute inset-y-0 right-0 left-11 flex gap-[2px]">
          {data.map((d, i) => {
            const h = d.revenue ? Math.max(2, Math.round((d.revenue / top) * PLOT)) : 0;
            const on = hover === i;
            const label = i === peak || d.partial;
            return (
              <button
                key={d.day}
                type="button"
                className="group relative flex min-w-0 flex-1 flex-col items-center outline-none"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${weekday(d.day)} ${formatDayKey(d.day)}: doanh thu ${formatMoney(d.revenue)} đồng, ${d.receipts} hóa đơn${d.partial ? ", hôm nay đang bán" : ""}`}
              >
                <div className="relative flex w-full justify-center" style={{ height: PLOT }}>
                  {on ? (
                    <div
                      role="tooltip"
                      className={cn(
                        "absolute z-10 rounded-[8px] bg-ink px-2.5 py-1.5 text-xs leading-snug whitespace-nowrap text-white",
                        // Cột sát mép: neo khung chú thích vào mép để không tràn ra ngoài
                        i < 3
                          ? "left-0"
                          : i >= data.length - 3
                            ? "right-0 text-right"
                            : "text-center",
                      )}
                      style={{ bottom: h + 10 }}
                    >
                      <b className="num">{formatMoney(d.revenue)}đ</b>
                      <br />
                      <span className="text-white/75">
                        {d.partial ? "Hôm nay, tới lúc này · " : ""}
                        {weekday(d.day)} {formatDayKey(d.day).slice(0, 5)} · {d.receipts} hóa đơn
                      </span>
                    </div>
                  ) : null}
                  {label && !on && d.revenue ? (
                    <span
                      className="num absolute text-[11px] font-semibold text-ink"
                      style={{ bottom: h + 4 }}
                    >
                      {short(d.revenue)}
                    </span>
                  ) : null}
                  <div
                    className={cn(
                      "absolute bottom-0 w-full max-w-[24px] rounded-t-[4px] transition-colors",
                      d.partial
                        ? "bg-brand-600/35"
                        : on
                          ? "bg-brand-800"
                          : "bg-brand-600 group-focus-visible:bg-brand-800",
                    )}
                    style={{ height: h }}
                  />
                </div>
                <span
                  className={cn(
                    "num mt-1.5 text-[11px] whitespace-nowrap",
                    d.partial ? "font-semibold text-ink" : "text-subtle",
                    // Màn hẹp: cách một ngày mới ghi nhãn để chữ không chồng nhau
                    (data.length - 1 - i) % 2 === 1 && "invisible md:visible",
                  )}
                >
                  {Number(d.day.slice(8))}/{Number(d.day.slice(5, 7))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {/* Bảng số liệu cho trình đọc màn hình và khi in */}
      <table className="sr-only">
        <caption>Doanh thu 14 ngày bán hàng gần nhất</caption>
        <thead>
          <tr>
            <th>Ngày</th>
            <th>Doanh thu</th>
            <th>Hóa đơn</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <td>{formatDayKey(d.day)}</td>
              <td>{formatMoney(d.revenue)}</td>
              <td>{d.receipts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
