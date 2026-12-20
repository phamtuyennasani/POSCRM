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

export function SalesDashboard({ d, branchName }: { d: Dashboard; branchName?: string }) {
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
          <h1 className="text-2xl leading-tight font-semibold sm:text-[28px]">Tổng quan</h1>
          <p className="mt-1 text-sm text-subtle">
            {branchName && <>{branchName} · </>}
            {period} · cập nhật {formatTime(d.generatedAt)} · cắt ngày lúc {d.cutoff}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div
            className="flex max-w-full overflow-x-auto rounded-xl bg-sunk-2 p-1"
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
                  "rounded-lg px-2 py-2 text-[13px] font-medium whitespace-nowrap sm:px-3",
                  d.range === k ? "bg-white text-ink shadow-sm" : "text-ink-2 hover:text-ink",
                )}
              >
                {DASHBOARD_RANGE_LABEL[k]}
              </Link>
            ))}
          </div>
          {branchName && (
            <Link
              href={"/quan-ly/chi-nhanh?day=" + d.days.from + "&to=" + d.days.to}
              className="inline-flex h-10 items-center rounded-ctl bg-brand-50 px-3.5 text-sm font-semibold text-brand-800 hover:bg-brand-100"
            >
              Tất cả chi nhánh
            </Link>
          )}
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-[1.5fr_1fr_1fr_1fr_1.15fr] xl:gap-4">
        <Kpi
          dark
          className="col-span-full xl:col-span-1"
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
          hint={r.receipts ? `TB ${formatMoney(avg)}đ mỗi đơn` : "Chưa có hóa đơn"}
        />
        <Kpi
          label="Lượt khách"
          value={r.guests + (r.open?.guests ?? 0)}
          hint={`${d.seated} khách đang ngồi`}
        />
        <Kpi
          label="Bàn đang dùng"
          value={
            <>
              {d.tables.busy}
              <span className="text-base font-normal text-subtle"> / {d.tables.total}</span>
            </>
          }
          hint={`${d.tables.total - d.tables.busy} bàn trống`}
        />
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

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(296px,1fr)]">
        <Section
          title="Doanh thu 14 ngày"
          className="gap-4"
          aside={
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-subtle">
              <span className="flex items-center gap-2">
                <span className="size-2.5 rounded-sm bg-line-strong" />
                Ngày đã qua
              </span>
              {d.daily.some((x) => x.partial) && (
                <span className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm bg-brand-700" />
                  Hôm nay
                </span>
              )}
            </div>
          }
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pb-3 text-[13px] text-subtle">
            <strong className="num text-lg font-semibold text-ink">{formatMoney(fullSum)}đ</strong>
            <span>trong {full.length} ngày đã qua</span>
            <span className="num">
              Trung bình {formatMoney(full.length ? Math.round(fullSum / full.length) : 0)}đ/ngày
            </span>
          </div>
          <RevenueBars data={d.daily} />
        </Section>
        <Section title="Theo hình thức thanh toán">
          {r.byMethod.length ? (
            <div className="flex flex-col divide-y divide-line-soft text-sm">
              {r.byMethod.map((m) => (
                <div
                  key={`${m.kind}-${m.name}`}
                  className="flex flex-wrap items-baseline gap-2 py-3"
                >
                  <span className="min-w-0 flex-1">
                    {m.name} <span className="text-subtle">· {m.count} lần</span>
                  </span>
                  <span className="num w-10 text-right text-subtle">
                    {totalPaid ? Math.round((m.amount / totalPaid) * 100) : 0}%
                  </span>
                  <span className="num min-w-20 text-right font-semibold">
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
          <div className="mt-auto flex flex-col gap-2 rounded-xl bg-soft p-4 text-[13px] text-subtle">
            <span>
              Tiền mặt dự kiến trong két
              {d.expectedCash ? ` · ${d.expectedCash.shift}` : ""}
            </span>
            <b className="num text-xl font-semibold text-ink">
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
