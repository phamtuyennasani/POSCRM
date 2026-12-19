"use client";

import { useRemoteReport } from "@/components/reports/remote";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Cancellations, ItemsTable, Kpi, Section } from "@/components/reports/report-view";
import { RevenueBars } from "@/components/reports/revenue-bars";
import { useServerEvents } from "@/lib/client/events";
import { cn } from "@/lib/cn";
import { formatDayKey, formatMoney, formatTime } from "@/lib/format";
import { DASHBOARD_RANGES, DASHBOARD_RANGE_LABEL, type Dashboard } from "@/modules/reports/shared";

// Trang Tổng quan (1B.5.4): số liệu bán hàng cho chủ quán, quản lý. Tự cập nhật khi có đơn
// thu tiền, đổi bàn (tối đa 15 giây một lần) và mỗi phút.

export function SalesDashboard({ d }: { d: Dashboard }) {
  const remote = useRemoteReport();
  const router = useRouter();
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = () => {
    if (timer.current) return;
    const wait = Math.max(0, 15_000 - (Date.now() - last.current));
    timer.current = setTimeout(() => {
      timer.current = null;
      last.current = Date.now();
      router.refresh();
    }, wait);
  };
  useServerEvents(["order.updated", "tables.changed", "shift.changed"], refresh);
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 60_000);
    return () => {
      clearInterval(t);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [router]);

  const r = d.report;
  const avg = r.receipts ? Math.round(r.revenue / r.receipts) : 0;
  const change =
    d.compare && d.compare.revenue > 0
      ? Math.round(((r.revenue - d.compare.revenue) / d.compare.revenue) * 100)
      : null;
  const full = d.daily.filter((x) => !x.partial);
  const fullSum = full.reduce((s, x) => s + x.revenue, 0);
  const totalPaid = r.byMethod.reduce((s, m) => s + m.amount, 0);
  const period =
    d.days.from === d.days.to
      ? `Ngày bán hàng ${formatDayKey(d.days.from)}`
      : `${formatDayKey(d.days.from)} – ${formatDayKey(d.days.to)}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[27px] leading-tight font-bold tracking-[-0.01em]">Tổng quan</h1>
          <p className="mt-1 text-[15px] text-subtle">
            {period} · cập nhật {formatTime(d.generatedAt)} · cắt ngày lúc {d.cutoff}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex rounded-[12px] bg-sunk-2 p-1"
            role="tablist"
            aria-label="Khoảng thời gian"
          >
            {DASHBOARD_RANGES.map((k) => (
              <Link
                key={k}
                href={k === "today" ? "/quan-ly" : `/quan-ly?ky=${k}`}
                role="tab"
                aria-selected={d.range === k}
                className={cn(
                  "rounded-[9px] px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap sm:px-3.5",
                  d.range === k ? "bg-white text-ink shadow-sm" : "text-ink-2 hover:text-ink",
                )}
              >
                {DASHBOARD_RANGE_LABEL[k]}
              </Link>
            ))}
          </div>
          <Link
            href={
              d.days.from === d.days.to
                ? `/quan-ly/bao-cao?ngay=${d.days.from}`
                : "/quan-ly/bao-cao"
            }
            className="inline-flex h-10 items-center rounded-[11px] border border-line-2 bg-white px-3.5 text-sm font-semibold hover:bg-sunk"
          >
            Báo cáo chi tiết
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(190px,1fr))] sm:gap-3.5">
        <Kpi
          dark
          className="col-span-2 sm:col-span-1"
          label={d.range === "today" ? "Doanh thu hôm nay" : `Doanh thu ${d.label.toLowerCase()}`}
          value={<span data-testid="doanh-thu-tong-quan">{formatMoney(r.revenue)}đ</span>}
          hint={
            change != null ? (
              <span className="inline-flex items-center gap-1">
                {change >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                {Math.abs(change)}% so với {d.compare!.label}
              </span>
            ) : d.compare ? (
              `Cùng giờ tuần trước chưa có doanh thu`
            ) : undefined
          }
        />
        <Kpi
          label="Hóa đơn"
          value={r.receipts}
          hint={r.receipts ? `Trung bình ${formatMoney(avg)}đ / hóa đơn` : "Chưa có hóa đơn"}
        />
        <Kpi
          label="Lượt khách"
          value={r.guests + (r.open?.guests ?? 0)}
          hint={`${d.seated} khách đang ngồi`}
        />
        <div className="min-w-0 rounded-[16px] border border-line bg-white px-4 py-4">
          <div className="text-[13px] text-subtle">Bàn đang dùng</div>
          <div className="mt-1.5 text-[24px] leading-tight font-bold">
            {d.tables.busy}
            <span className="text-[17px] text-subtle"> / {d.tables.total}</span>
          </div>
          <div
            className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-sunk-2"
            role="img"
            aria-label={`${d.tables.busy} trên ${d.tables.total} bàn đang có khách`}
          >
            <div
              className="h-full rounded-full bg-brand-600"
              style={{ width: `${d.tables.total ? (d.tables.busy / d.tables.total) * 100 : 0}%` }}
            />
          </div>
        </div>
        <Kpi
          label="Hủy món · giảm giá"
          value={`${r.cancels.count} · ${r.discountCount}`}
          tone={r.cancels.afterProvisional ? "danger" : undefined}
          hint={
            r.cancels.afterProvisional ? (
              <Link
                href={`/quan-ly/bao-cao/bat-thuong?tu=${d.days.from}&den=${d.days.to}`}
                className="font-bold text-danger-700 underline"
              >
                {r.cancels.afterProvisional} lần hủy sau khi in tạm tính
              </Link>
            ) : (
              `Hủy ${formatMoney(r.cancels.amount)}đ · giảm ${formatMoney(r.itemDiscount + r.orderDiscount)}đ`
            )
          }
        />
      </div>

      <div className="flex flex-wrap gap-5">
        <Section
          title="Doanh thu 14 ngày"
          className="flex-[2_1_520px]"
          aside={
            <span className="text-[13px] text-subtle">
              {full.length} ngày đủ: {formatMoney(fullSum)}đ · trung bình{" "}
              {formatMoney(full.length ? Math.round(fullSum / full.length) : 0)}đ/ngày · cột nhạt là
              hôm nay đang bán
            </span>
          }
        >
          <RevenueBars data={d.daily} />
        </Section>
        <Section title="Theo hình thức thanh toán" className="flex-[1_1_300px]">
          {r.byMethod.length ? (
            <div className="flex flex-col gap-2.5 text-sm">
              {r.byMethod.map((m) => (
                <div key={`${m.kind}-${m.name}`} className="flex items-baseline gap-2.5">
                  <span className="min-w-0 flex-1">
                    {m.name} <span className="text-subtle">· {m.count} lần</span>
                  </span>
                  <span className="num w-10 text-right text-subtle">
                    {totalPaid ? Math.round((m.amount / totalPaid) * 100) : 0}%
                  </span>
                  <span className="num w-[104px] text-right font-semibold">
                    {formatMoney(m.amount)}
                  </span>
                </div>
              ))}
              {r.byType.length > 1 ? (
                <p className="text-[13px] text-subtle">
                  {r.byType.map((t) => `${t.label} ${formatMoney(t.amount)}`).join(" · ")}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-[13px] text-subtle">Chưa có hóa đơn trong kỳ.</p>
          )}
          {r.open && r.open.orders ? (
            <p className="text-[13px] text-ink-2">
              Đang mở {r.open.orders} đơn · {formatMoney(r.open.amount)}đ chưa tính vào doanh thu.
            </p>
          ) : null}
          <div className="mt-auto flex justify-between rounded-[12px] bg-sunk px-3.5 py-3 text-[13px] text-ink-2">
            <span>
              Tiền mặt trong két (lý thuyết)
              {d.expectedCash ? ` · ${d.expectedCash.shift}` : ""}
            </span>
            <b className="num text-ink">
              {d.expectedCash ? `${formatMoney(d.expectedCash.amount)}đ` : "Chưa mở ca"}
            </b>
          </div>
        </Section>
      </div>

      <div className="flex flex-wrap gap-5">
        <Section
          title={`Món bán chạy · ${d.label.toLowerCase()}`}
          className="flex-[3_1_380px]"
          aside={
            !remote && (
              <Link href="/quan-ly/mon" className="text-[13px] font-semibold text-brand-700">
                Xem thực đơn
              </Link>
            )
          }
        >
          <ItemsTable items={r.items} limit={8} />
        </Section>
        <Section title="Hủy món theo lý do" className="flex-[3_1_360px]">
          <Cancellations r={r} detail={false} />
        </Section>
      </div>
    </div>
  );
}
