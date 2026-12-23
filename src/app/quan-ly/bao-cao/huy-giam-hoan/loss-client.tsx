"use client";

import { useRemoteReport } from "@/components/reports/remote";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { ExportLink, PeriodBar, usePeriodReport } from "@/components/reports/period-bar";
import { Kpi } from "@/components/reports/report-view";
import {
  ReportTable,
  Share,
  useBranchColumn,
  type Column,
} from "@/components/reports/report-table";
import { useBranchLink } from "@/lib/client/branch-scope";
import { cn } from "@/lib/cn";
import { formatMoney, formatShortDate, formatTime } from "@/lib/format";
import {
  percentText,
  type LossGroup,
  type LossLine,
  type LossReport,
  type Period,
} from "@/modules/reports/ops-shared";

// Trang "Hủy món, giảm giá, hoàn tiền" (2.10.2): theo lý do, theo người làm, từng lần.

type Tab = "cancels" | "discounts" | "refunds";

export function LossClient({ today, initial }: { today: string; initial: Period | null }) {
  const { period, preset, change, data, error, loading, exportHref } = usePeriodReport<LossReport>(
    "/api/reports/losses",
    today,
    initial,
  );
  const [tab, setTab] = useState<Tab>("cancels");
  const part = (v: number) =>
    data?.revenue ? `${percentText(v, data.revenue)} doanh thu` : undefined;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Báo cáo", "Hủy món, giảm giá, hoàn tiền"]}
        title="Hủy món, giảm giá, hoàn tiền"
        description="Ai làm, ai duyệt, vì lý do gì, hết bao nhiêu tiền."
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Kpi
              label={`Hủy món · ${data.cancels.count} lần`}
              value={<span data-testid="tien-huy">{formatMoney(data.cancels.amount)}đ</span>}
              hint={
                data.cancels.afterProvisional ? (
                  <b className="text-danger-700">
                    {data.cancels.afterProvisional} lần sau khi in tạm tính
                  </b>
                ) : (
                  part(data.cancels.amount)
                )
              }
            />
            <Kpi
              label={`Giảm giá · ${data.discounts.count} lần`}
              value={<span data-testid="tien-giam">{formatMoney(data.discounts.amount)}đ</span>}
              hint={part(data.discounts.amount)}
            />
            <Kpi
              label={`Hoàn tiền · ${data.refunds.count} phiếu`}
              value={<span data-testid="tien-hoan">{formatMoney(data.refunds.amount)}đ</span>}
              hint={part(data.refunds.amount)}
            />
          </div>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { value: "cancels", label: "Hủy món", badge: data.cancels.count },
              { value: "discounts", label: "Giảm giá", badge: data.discounts.count },
              { value: "refunds", label: "Hoàn tiền", badge: data.refunds.count },
            ]}
          />
          {tab === "cancels" ? <Cancels r={data} /> : null}
          {tab === "discounts" ? <Discounts r={data} /> : null}
          {tab === "refunds" ? <Refunds r={data} /> : null}
        </div>
      )}
    </div>
  );
}

function Cancels({ r }: { r: LossReport }) {
  return (
    <>
      <Groups
        sets={[
          ["Theo lý do", r.cancels.byReason],
          ["Theo người hủy", r.cancels.byUser],
        ]}
      />
      <Lines
        title="Từng lần hủy món"
        description="Món đã gửi bếp rồi mới hủy, kể cả hủy theo cả đơn. Món chưa gửi bếp xóa đi không tính."
        count={r.cancels.count}
        lines={r.cancels.lines}
        what="Món"
        by="Người hủy"
        testId="bang-huy-mon"
      />
      {r.cancelledOrders.length ? (
        <Lines
          title="Đơn hủy cả đơn"
          description="Tiền là phần món đã gửi bếp, đã tính ở danh sách trên."
          count={r.cancelledOrders.length}
          lines={r.cancelledOrders}
          by="Người hủy"
        />
      ) : null}
      {r.returns.count ? (
        <Lines
          title="Khách trả lại, cân lại nhẹ hơn"
          description={`${formatMoney(r.returns.amount)}đ đã trừ khỏi đơn trước khi thu tiền. Liệt kê riêng, không cộng vào tiền hủy món.`}
          count={r.returns.count}
          lines={r.returns.lines}
          what="Món"
          by="Người ghi"
          testId="bang-tra-lai"
        />
      ) : null}
    </>
  );
}

function Discounts({ r }: { r: LossReport }) {
  return (
    <>
      <Groups
        sets={[
          ["Theo lý do", r.discounts.byReason],
          ["Theo người giảm", r.discounts.byUser],
        ]}
      />
      <Lines
        title="Từng lần giảm giá"
        description={`Ở các hóa đơn thu đủ tiền trong kỳ: giảm từng món ${formatMoney(r.discounts.items)}đ, giảm cả đơn ${formatMoney(r.discounts.orders)}đ.`}
        count={r.discounts.count}
        lines={r.discounts.lines}
        what="Giảm cho"
        by="Người giảm"
        testId="bang-giam-gia"
      />
      {r.prices.count ? (
        <Lines
          title="Sửa giá món"
          description="Bán khác giá gốc. Liệt kê riêng, không cộng vào tiền giảm giá."
          count={r.prices.count}
          lines={r.prices.lines}
          what="Món · giá gốc → giá bán"
          amount="Bán thấp hơn"
          by="Người sửa"
        />
      ) : null}
    </>
  );
}

function Refunds({ r }: { r: LossReport }) {
  const remote = useRemoteReport();
  const link = useBranchLink();
  return (
    <>
      <Groups
        sets={[
          ["Theo lý do", r.refunds.byReason],
          ["Theo người lập", r.refunds.byUser],
          ["Theo hình thức", r.refunds.byMethod],
        ]}
      />
      <Lines
        title="Từng phiếu hoàn tiền"
        description={
          remote ? (
            "Phiếu lập trong kỳ."
          ) : (
            <>
              Phiếu lập trong kỳ. In lại, xem món đã hoàn ở trang{" "}
              <Link
                href={link("/quan-ly/phieu-hoan-tien")}
                className="font-semibold text-brand-700"
              >
                Phiếu hoàn tiền
              </Link>
              .
            </>
          )
        }
        count={r.refunds.count}
        lines={r.refunds.lines}
        what="Phiếu"
        by="Người lập"
      />
    </>
  );
}

/** Các bảng gộp đặt cạnh nhau. */
function Groups({ sets }: { sets: [string, LossGroup[]][] }) {
  return (
    <div className="flex flex-wrap gap-4">
      {sets.map(([title, rows]) => (
        <Group key={title} title={title} rows={rows} />
      ))}
    </div>
  );
}

function Group({ title, rows }: { title: string; rows: LossGroup[] }) {
  const whole = rows.reduce((a, x) => a + x.amount, 0);
  const max = Math.max(0, ...rows.map((x) => x.amount));
  const columns: Column<LossGroup>[] = [
    { header: "Tên", cell: (x) => <span className="font-semibold">{x.name}</span> },
    { header: "Số lần", cell: (x) => x.count, right: true },
    { header: "Số tiền", cell: (x) => <b>{formatMoney(x.amount)}</b>, right: true },
    {
      header: "Tỷ trọng",
      cell: (x) => <Share part={x.amount} whole={whole} max={max} />,
      right: true,
    },
  ];
  return (
    <Card className="min-w-0 flex-[1_1_400px] overflow-hidden">
      <CardHeader title={title} />
      <div className="mt-3">
        <ReportTable
          rows={rows}
          rowKey={(x, n) => `${n}-${x.name}`}
          columns={columns}
          minWidth={380}
          page={10}
          empty="Không có lần nào trong kỳ."
        />
      </div>
    </Card>
  );
}

function Lines({
  title,
  description,
  count,
  lines,
  what,
  amount = "Số tiền",
  by,
  testId,
}: {
  title: string;
  description?: ReactNode;
  count: number;
  lines: LossLine[];
  what?: string;
  amount?: string;
  by: string;
  testId?: string;
}) {
  const remote = useRemoteReport();
  const link = useBranchLink();
  const branch = useBranchColumn(lines);
  const columns: Column<LossLine>[] = [
    {
      header: "Lúc",
      cell: (l) => (
        <>
          {formatTime(l.at)} <span className="text-subtle">{formatShortDate(l.at)}</span>
        </>
      ),
      className: "num whitespace-nowrap",
    },
    ...branch,
    {
      header: "Đơn",
      cell: (l) => (
        <>
          <span className="font-semibold">{l.label}</span>
          <div className="text-xs">
            {l.closed ? (
              remote ? (
                <span>{l.order}</span>
              ) : (
                <Link
                  href={link(`/quan-ly/hoa-don?don=${l.orderId}`)}
                  className="font-semibold text-brand-700"
                >
                  {l.order}
                </Link>
              )
            ) : (
              <span className="text-subtle">{l.order} · chưa đóng</span>
            )}
          </div>
        </>
      ),
      className: "whitespace-nowrap",
    },
    ...(what
      ? [
          {
            header: what,
            cell: (l: LossLine) => (
              <>
                {l.what}{" "}
                {l.flag && l.flag !== "cả đơn" ? (
                  <Badge tone={l.flag === "sau tạm tính" ? "red" : "gray"}>{l.flag}</Badge>
                ) : null}
              </>
            ),
          },
        ]
      : []),
    { header: "Lý do", cell: (l) => l.reason, className: "text-ink-2" },
    { header: by, cell: (l) => l.by ?? "–" },
    { header: "Người duyệt", cell: (l) => l.approvedBy ?? "–", className: "text-ink-2" },
    { header: amount, cell: (l) => <b>{formatMoney(l.amount)}</b>, right: true },
  ];
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader title={title} description={description} />
      <div className="mt-3">
        <ReportTable
          testId={testId}
          rows={lines}
          rowKey={(l, n) => `${n}-${l.orderId}`}
          columns={columns}
          minWidth={(what ? 860 : 700) + (branch.length ? 140 : 0)}
          page={branch.length ? 20 : undefined}
          empty="Không có lần nào trong kỳ."
        />
      </div>
      {count > lines.length ? (
        <p className="border-t border-line-soft px-5 py-3 text-[13px] text-subtle">
          Đang hiện {lines.length} dòng mới nhất trong {count} dòng. Xuất Excel để xem đủ.
        </p>
      ) : null}
    </Card>
  );
}
