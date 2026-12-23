"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";

// Biểu đồ cột một chuỗi số tiền: cột mảnh bo đầu 4px, lưới mảnh, chỉ ghi số ở cột cao nhất và cột
// đang dở; rê chuột hoặc dùng phím Tab để xem từng cột. Dùng cho Tổng quan và Bán hàng theo kỳ.

export interface Bar {
  key: string;
  axis: string; // nhãn ngắn dưới cột
  value: number;
  note: ReactNode; // dòng phụ trong khung chú thích
  label: string; // đọc cho trình đọc màn hình
  partial?: boolean; // chưa xong (hôm nay đang bán): cột xanh
}

/** Bước lưới tròn số: 1, 2, 5 × 10^n. */
function niceStep(max: number) {
  const raw = max / 3;
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? p * 10;
}

function short(v: number) {
  if (v >= 1_000_000_000)
    return `${(v / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} tỷ`;
  if (v >= 1_000_000)
    return `${(v / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}tr`;
  if (v >= 1000) return `${Math.round(v / 1000)}k`;
  return String(v);
}

export function BarChart({ data }: { data: Bar[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).reverse();
  const peak = data.reduce((best, d, i) => (d.value > data[best].value ? i : best), 0);
  // Nhiều cột thì cách vài cột mới ghi nhãn, luôn giữ nhãn cột cuối
  const every = Math.ceil(data.length / 16);
  const PLOT = 224;
  const current = data.findIndex((d) => d.partial);

  return (
    <div className="relative" style={{ height: PLOT + 32 }}>
      {/* Lưới ngang mảnh, nhãn trục bên trái */}
      <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: PLOT }}>
        {ticks.map((t) => (
          <div
            key={t}
            className="absolute inset-x-0 flex items-center gap-2"
            style={{ top: PLOT - (t / top) * PLOT }}
          >
            <span className="num w-11 -translate-y-1/2 text-right text-xs whitespace-nowrap text-subtle">
              {short(t)}
            </span>
            <span
              className={cn("h-px flex-1 -translate-y-1/2", t === 0 ? "bg-line-2" : "bg-line-soft")}
            />
          </div>
        ))}
      </div>
      <div className="absolute inset-y-0 right-0 left-13 flex gap-0.5">
        {data.map((d, i) => {
          const h = d.value ? Math.max(2, Math.round((d.value / top) * PLOT)) : 0;
          const on = hover === i;
          const fromEnd = data.length - 1 - i;
          return (
            <button
              key={d.key}
              type="button"
              className="group relative flex min-w-0 flex-1 flex-col items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-700"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={d.label}
            >
              <div className="relative flex w-full justify-center" style={{ height: PLOT }}>
                {on ? (
                  <div
                    role="tooltip"
                    className={cn(
                      "absolute z-10 rounded-ctl bg-ink px-2.5 py-1.5 text-xs leading-snug whitespace-nowrap text-white",
                      // Cột sát mép: neo khung chú thích vào mép để không tràn ra ngoài
                      i < 3
                        ? "left-0"
                        : i >= data.length - 3
                          ? "right-0 text-right"
                          : "text-center",
                    )}
                    style={{ bottom: h + 10 }}
                  >
                    <b className="num">{formatMoney(d.value)}đ</b>
                    <br />
                    <span className="text-white/75">{d.note}</span>
                  </div>
                ) : null}
                {(i === peak || d.partial) && !on && d.value ? (
                  <span
                    className={cn(
                      "num absolute text-xs font-semibold whitespace-nowrap text-ink",
                      i === data.length - 1 && "max-md:right-0",
                    )}
                    style={{ bottom: h + 4 }}
                  >
                    {short(d.value)}
                  </span>
                ) : null}
                <div
                  className={cn(
                    "absolute bottom-0 w-[72%] max-w-9 rounded-t-[4px] transition-colors",
                    on
                      ? "bg-brand-800"
                      : (current >= 0 ? d.partial : i === peak)
                        ? "bg-brand-700"
                        : "bg-line-strong",
                  )}
                  style={{ height: h }}
                />
              </div>
              <span
                className={cn(
                  "num mt-2 text-xs whitespace-nowrap",
                  i === data.length - 1 && "max-md:self-end",
                  d.partial ? "font-semibold text-brand-800" : "text-subtle",
                  // Màn hẹp thưa thêm một nửa để chữ không chồng nhau
                  fromEnd % every !== 0
                    ? "invisible"
                    : data.length > 8 && fromEnd % (every * 2) !== 0 && "invisible md:visible",
                )}
              >
                {d.axis}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
