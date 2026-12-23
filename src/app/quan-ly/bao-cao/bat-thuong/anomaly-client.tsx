"use client";

import { useRemoteReport } from "@/components/reports/remote";
import { useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Pills } from "@/components/ui/tabs";
import { ExportLink, PeriodBar, usePeriodReport } from "@/components/reports/period-bar";
import { ReportTable, useBranchColumn, type Column } from "@/components/reports/report-table";
import { useBranchLink } from "@/lib/client/branch-scope";
import { cn } from "@/lib/cn";
import { formatMoney, formatShortDate, formatSpan, formatTime } from "@/lib/format";
import {
  ANOMALY_KINDS,
  ANOMALY_LABEL,
  ANOMALY_TITLE,
  percentText,
  RATE_BASES,
  RATE_BASIS_LABEL,
  RATE_MIN_COUNT,
  type AnomalyEvent,
  type AnomalyKind,
  type AnomalyReport,
  type Period,
  type RateBasis,
  type StaffRate,
} from "@/modules/reports/ops-shared";

// Trang "Dấu hiệu bất thường" (2.10.3) theo bộ giao diện: bốn ô đếm, danh sách sự việc, tỷ lệ hủy
// món và giảm giá của từng người so với phần còn lại của quán. Xem nhiều chi nhánh thì sự việc của mọi nơi
// vào chung một danh sách, còn tỷ lệ vẫn so trong nội bộ từng chi nhánh.

const times = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });

export function AnomalyClient({
  today,
  initial,
  canSettings,
}: {
  today: string;
  initial: Period | null;
  canSettings: boolean;
}) {
  const remote = useRemoteReport();
  const link = useBranchLink();
  const { period, preset, change, data, error, loading, exportHref } =
    usePeriodReport<AnomalyReport>("/api/reports/anomalies", today, initial);
  const [kind, setKind] = useState<AnomalyKind | null>(null);
  const events = data?.events.filter((e) => !kind || e.kind === kind) ?? [];
  const branch = useBranchColumn(events);
  const columns: Column<AnomalyEvent>[] = [
    EVENT_TIME,
    ...branch,
    ...EVENT_COLUMNS,
    // Trang xem từ xa không mở được hóa đơn
    ...(remote
      ? []
      : [
          {
            header: "",
            cell: (e: AnomalyEvent) =>
              e.order ? (
                <Link
                  href={link(`/quan-ly/hoa-don?don=${e.order.id}`)}
                  className="font-semibold text-brand-700"
                >
                  Xem đơn
                </Link>
              ) : e.kind === "DRAWER" ? null : (
                <span className="text-subtle">Chưa đóng</span>
              ),
            className: "whitespace-nowrap",
          },
        ]),
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Báo cáo", "Dấu hiệu bất thường"]}
        title="Dấu hiệu bất thường"
        description="Các thao tác nên xem lại vì có thể gây thất thoát. Phần mềm chỉ liệt kê, không kết luận ai làm sai."
        actions={<ExportLink href={exportHref} />}
      />
      <PeriodBar period={period} preset={preset} today={today} onChange={change} />

      {!data ? (
        <Card>
          <Empty title={error ?? "Đang tải…"} />
        </Card>
      ) : (
        <div
          className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-50")}
          aria-busy={loading}
        >
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {ANOMALY_KINDS.map((k) => (
              <Tile
                key={k}
                kind={k}
                r={data}
                active={kind === k}
                onClick={() => setKind(kind === k ? null : k)}
              />
            ))}
          </div>

          <Card className="min-w-0 overflow-hidden">
            <CardHeader
              title={kind ? ANOMALY_TITLE[kind] : "Sự việc"}
              description={
                <>
                  {data.limitsDiffer
                    ? "Mỗi chi nhánh liệt kê theo ngưỡng in tạm tính và thời gian mở đơn đã đặt cho chi nhánh đó."
                    : `In tạm tính từ ${data.limits.prints} lần, đơn mở quá ${formatSpan(data.limits.openMinutes)} thì liệt kê.`}{" "}
                  {canSettings && !remote ? (
                    <Link
                      href={link("/quan-ly/cai-dat?tab=bao-cao")}
                      className="font-semibold text-brand-700"
                    >
                      Đổi ngưỡng
                    </Link>
                  ) : null}
                </>
              }
              actions={
                kind ? (
                  <button
                    type="button"
                    className="text-sm font-semibold text-brand-700"
                    onClick={() => setKind(null)}
                  >
                    Xem tất cả {data.totalEvents} sự việc
                  </button>
                ) : undefined
              }
            />
            <div className="mt-3">
              <ReportTable
                testId="bang-su-viec"
                rows={events}
                rowKey={(e, n) => `${n}-${e.kind}-${e.at}`}
                columns={columns}
                minWidth={branch.length ? 840 : 700}
                page={branch.length ? 20 : undefined}
                empty={
                  kind ? "Không có sự việc loại này trong kỳ." : "Không có dấu hiệu nào trong kỳ."
                }
              />
            </div>
            {data.totalEvents > data.events.length ? (
              <p className="border-t border-line-soft px-5 py-3 text-[13px] text-subtle">
                Đang xem {data.events.length} sự việc mới nhất trong {data.totalEvents}. Xuất Excel
                để xem đủ.
              </p>
            ) : null}
          </Card>

          <Rates r={data} />
        </div>
      )}
    </div>
  );
}

function Tile({
  kind,
  r,
  active,
  onClick,
}: {
  kind: AnomalyKind;
  r: AnomalyReport;
  active: boolean;
  onClick: () => void;
}) {
  const n = r.counts[kind];
  const red = kind === "CANCEL_AFTER_BILL" || kind === "DRAWER";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-testid={`dau-hieu-${kind}`}
      className={cn(
        "min-w-0 rounded-card border border-t-4 border-line bg-white px-4 py-4 text-left hover:bg-[#fbfaf7]",
        n === 0 ? "border-t-brand-200" : red ? "border-t-danger-600" : "border-t-warn-500",
        active && "ring-2 ring-brand-700",
      )}
    >
      <span className="block text-[13px] text-subtle">{ANOMALY_TITLE[kind]}</span>
      <span className="num mt-1 block text-[26px] font-bold">{n}</span>
      <span className="mt-0.5 block truncate text-xs text-subtle">
        {n ? r.samples[kind].join(", ") : "Không có"}
      </span>
    </button>
  );
}

const EVENT_TIME: Column<AnomalyEvent> = {
  header: "Giờ",
  cell: (e) => (
    <>
      {formatTime(e.at)} <span className="text-subtle">{formatShortDate(e.at)}</span>
    </>
  ),
  className: "num whitespace-nowrap",
};

const EVENT_COLUMNS: Column<AnomalyEvent>[] = [
  {
    header: "Loại",
    cell: (e) => <Badge tone={e.severe ? "red" : "amber"}>{ANOMALY_LABEL[e.kind]}</Badge>,
  },
  {
    header: "Chi tiết",
    cell: (e) => (
      <>
        <b>{e.place}</b> · {e.detail}
      </>
    ),
  },
  { header: "Nhân viên", cell: (e) => e.by ?? "–" },
  { header: "Người duyệt", cell: (e) => e.approvedBy ?? "–", className: "text-ink-2" },
];

function Rates({ r }: { r: AnomalyReport }) {
  const [basis, setBasis] = useState<RateBasis>("actor");
  const rows = r.rates[basis];
  const branch = useBranchColumn(rows);
  const columns: Column<StaffRate>[] = [
    { header: "Nhân viên", cell: (x) => <span className="font-semibold">{x.name}</span> },
    ...branch,
    {
      header: "Tiền hàng",
      cell: (x) => (x.sold ? formatMoney(x.sold) : "–"),
      right: true,
    },
    {
      header: "Món hủy",
      cell: (x) => (
        <>
          {x.cancelCount ? formatMoney(x.cancelAmount) : "–"}
          {x.cancelCount ? <span className="text-subtle"> · {x.cancelCount} lần</span> : null}
        </>
      ),
      right: true,
      className: "whitespace-nowrap",
    },
    {
      header: "Tỷ lệ hủy",
      cell: (x) => percentText(x.cancelAmount, x.entered),
      right: true,
    },
    {
      header: "Giảm giá",
      cell: (x) => (
        <>
          {x.discountCount ? formatMoney(x.discountAmount) : "–"}
          {x.discountCount ? <span className="text-subtle"> · {x.discountCount} lần</span> : null}
        </>
      ),
      right: true,
      className: "whitespace-nowrap",
    },
    {
      header: "Tỷ lệ giảm",
      cell: (x) => percentText(x.discountAmount, x.sold),
      right: true,
    },
    {
      header: branch.length ? "So với phần còn lại của chi nhánh" : "So với phần còn lại của quán",
      cell: (x) => <Compare x={x} />,
    },
  ];
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 px-5 pt-5">
        <div className="min-w-0 flex-1 basis-[320px]">
          <h2 className="text-[17px] font-bold">Tỷ lệ hủy món và giảm giá theo nhân viên</h2>
          <p className="mt-1 text-[13px] text-subtle">
            {basis === "actor"
              ? "Tính cho người bấm hủy, bấm giảm giá; tiền hàng là món người đó nhập."
              : "Tính cho nhân viên phụ trách đơn, dù ai bấm."}{" "}
            {r.limitsDiffer
              ? `Đánh dấu theo ngưỡng của từng chi nhánh, khi có từ ${RATE_MIN_COUNT} lần.`
              : `Đánh dấu khi gấp ${times(r.limits.rateTimes)} lần trở lên và có từ ${RATE_MIN_COUNT} lần.`}
          </p>
        </div>
        <Pills
          value={basis}
          onChange={setBasis}
          items={RATE_BASES.map((b) => ({ value: b, label: RATE_BASIS_LABEL[b] }))}
        />
      </div>
      <div className="mt-3">
        <ReportTable
          testId="bang-ty-le"
          rows={rows}
          rowKey={(x) => `${x.branchId ?? ""}-${x.id ?? ""}`}
          columns={columns}
          minWidth={branch.length ? 960 : 820}
        />
      </div>
    </Card>
  );
}

function Compare({ x }: { x: StaffRate }) {
  const badges = [
    x.cancelHigh && (
      <Badge key="c" tone="red">
        {x.cancelTimes ? `Hủy món gấp ${times(x.cancelTimes)} lần` : "Chỉ người này hủy món"}
      </Badge>
    ),
    x.discountHigh && (
      <Badge key="d" tone="amber">
        {x.discountTimes ? `Giảm giá gấp ${times(x.discountTimes)} lần` : "Chỉ người này giảm giá"}
      </Badge>
    ),
  ].filter(Boolean);
  if (badges.length) return <span className="flex flex-wrap gap-1.5">{badges}</span>;
  if (!x.sold) return <span className="text-subtle">Không có tiền hàng để so</span>;
  return <Badge tone="green">Bình thường</Badge>;
}
