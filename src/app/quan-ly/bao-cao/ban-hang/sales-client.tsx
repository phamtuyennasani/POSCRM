"use client";

import { useRemoteReport } from "@/components/reports/remote";
import { useMemo, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { Pills, Tabs } from "@/components/ui/tabs";
import { BarChart } from "@/components/reports/bar-chart";
import { ExportLink, PeriodBar, usePeriodReport } from "@/components/reports/period-bar";
import { Kpi } from "@/components/reports/report-view";
import { ReportTable, Share, type Column } from "@/components/reports/report-table";
import { useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { cn } from "@/lib/cn";
import { formatDayKey, formatDuration, formatMoney, formatQty } from "@/lib/format";
import {
  hourText,
  percentText,
  periodDays,
  WEEKDAY_LABEL,
  WEEKDAY_SHORT,
  weekdayOf,
  type ChannelSalesRow,
  type ItemSalesRow,
  type Period,
  type SalesAnalysis,
  type StaffSalesRow,
  type TableSalesRow,
  type TimeRow,
} from "@/modules/reports/ops-shared";

// Trang "Bán hàng theo kỳ" (2.10.1, 2.10.4): một tập hóa đơn, năm cách xem, tổng luôn khớp doanh thu.

type Tab = "time" | "staff" | "items" | "tables" | "channels";
const TABS: { value: Tab; label: string }[] = [
  { value: "time", label: "Thời gian" },
  { value: "staff", label: "Nhân viên" },
  { value: "items", label: "Món" },
  { value: "tables", label: "Phòng bàn" },
  { value: "channels", label: "Kênh bán" },
];

const avg = (amount: number, n: number) => (n ? formatMoney(Math.round(amount / n)) : "–");
const minus = (v: number) => (v ? `−${formatMoney(v)}` : "–");
/** Khoản trừ: số đỏ; không có thì gạch ngang mờ. */
const Less = ({ v }: { v: number }) => (
  <span className={v ? "text-danger-700" : "text-subtle"}>{minus(v)}</span>
);
const maxOf = <T,>(rows: T[], f: (r: T) => number) => Math.max(0, ...rows.map(f));

export function SalesClient({ today, initial }: { today: string; initial: Period | null }) {
  const { period, preset, change, data, error, loading, exportHref } =
    usePeriodReport<SalesAnalysis>("/api/reports/sales", today, initial);
  const [tab, setTab] = useState<Tab>("time");
  const t = data?.total;
  const appCost = t ? t.commission + t.fee : 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Báo cáo", "Bán hàng theo kỳ"]}
        title="Bán hàng theo kỳ"
        description="Hóa đơn thu đủ tiền trong kỳ, xem theo thời gian, nhân viên, món, phòng bàn, kênh bán."
        actions={<ExportLink href={exportHref} />}
      />
      <PeriodBar period={period} preset={preset} today={today} onChange={change} />

      {!data || !t ? (
        <Card>
          <Empty title={error ?? "Đang tải…"} />
        </Card>
      ) : (
        <div
          className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-50")}
          aria-busy={loading}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              dark
              label="Doanh thu"
              value={<span data-testid="doanh-thu-ky">{formatMoney(t.revenue)}đ</span>}
              hint={
                t.refunds
                  ? `Hoàn ${formatMoney(t.refunds)}đ · thuần ${formatMoney(t.revenue - t.refunds)}đ`
                  : "Không có phiếu hoàn tiền"
              }
            />
            <Kpi label="Hóa đơn · khách" value={`${t.receipts} · ${t.guests}`} />
            <Kpi
              label="Trung bình / hóa đơn"
              value={t.receipts ? `${avg(t.revenue, t.receipts)}đ` : "–"}
              hint={t.guests ? `${avg(t.revenue, t.guests)}đ mỗi khách` : undefined}
            />
            <Kpi
              label="Còn lại sau hoàn tiền, phí app"
              value={`${formatMoney(t.remain)}đ`}
              hint={
                appCost ? `App giữ ${formatMoney(appCost)}đ · chưa trừ giá vốn` : "Chưa trừ giá vốn"
              }
            />
          </div>
          <Tabs value={tab} onChange={setTab} items={TABS} />
          {tab === "time" ? <TimeTab r={data} /> : null}
          {tab === "staff" ? <StaffTab r={data} /> : null}
          {tab === "items" ? <ItemsTab r={data} /> : null}
          {tab === "tables" ? <TablesTab r={data} /> : null}
          {tab === "channels" ? <ChannelsTab r={data} /> : null}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── Thời gian ─────────────────────────────

type TimeView = "day" | "hour" | "weekday" | "month";
const VIEW_LABEL: Record<TimeView, string> = {
  day: "Theo ngày",
  hour: "Theo giờ",
  weekday: "Theo thứ",
  month: "Theo tháng",
};

function TimeTab({ r }: { r: SalesAnalysis }) {
  const days = periodDays(r);
  const [picked, setPicked] = useState<TimeView | null>(null);
  // Chưa chọn thì tự lấy cách xem hợp với độ dài kỳ: một ngày xem theo giờ, kỳ dài xem theo tháng
  const view: TimeView = picked ?? (days === 1 ? "hour" : days > 62 ? "month" : "day");
  const all = { day: r.byDay, hour: r.byHour, weekday: r.byWeekday, month: r.byMonth }[view];
  const rows = view === "hour" ? trimHours(all) : all;
  const name = (x: TimeRow) =>
    view === "day"
      ? `${WEEKDAY_SHORT[weekdayOf(x.key)]} ${formatDayKey(x.key)}`
      : view === "hour"
        ? hourText(x.key)
        : view === "weekday"
          ? WEEKDAY_LABEL[Number(x.key)]
          : `Tháng ${Number(x.key.slice(5))}/${x.key.slice(0, 4)}`;
  const axis = (x: TimeRow) =>
    view === "day"
      ? `${Number(x.key.slice(8))}/${Number(x.key.slice(5, 7))}`
      : view === "hour"
        ? `${x.key}h`
        : view === "weekday"
          ? WEEKDAY_SHORT[Number(x.key)]
          : `T${Number(x.key.slice(5))}`;
  const partial = (x: TimeRow) => view === "day" && x.key === r.today;
  const max = maxOf(rows, (x) => x.revenue);
  const refunds = view === "day" || view === "month";
  const average = view !== "day" && days > 1;
  const columns: Column<TimeRow>[] = [
    {
      header: view === "hour" ? "Giờ thu tiền" : view === "day" ? "Ngày bán hàng" : "Kỳ",
      cell: (x) => (
        <span className="font-semibold whitespace-nowrap">
          {name(x)}
          {partial(x) ? <span className="font-normal text-subtle"> · đang bán</span> : null}
        </span>
      ),
      total: "Tổng",
    },
    { header: "Hóa đơn", cell: (x) => x.receipts, total: r.total.receipts, right: true },
    { header: "Khách", cell: (x) => x.guests, total: r.total.guests, right: true },
    {
      header: "Doanh thu",
      cell: (x) => <b>{formatMoney(x.revenue)}</b>,
      total: formatMoney(r.total.revenue),
      right: true,
    },
    ...(refunds
      ? [
          {
            header: "Hoàn tiền",
            cell: (x: TimeRow) => <Less v={x.refunds} />,
            total: minus(r.total.refunds),
            right: true,
          },
        ]
      : []),
    ...(average
      ? [
          {
            header: "Trung bình mỗi ngày",
            cell: (x: TimeRow) => avg(x.revenue, x.days),
            total: "",
            right: true,
          },
        ]
      : []),
    {
      header: "Tỷ trọng",
      cell: (x) => <Share part={x.revenue} whole={r.total.revenue} max={max} />,
      total: "",
      right: true,
    },
  ];
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h2 className="text-[17px] font-bold">Doanh thu {VIEW_LABEL[view].toLowerCase()}</h2>
        <Pills
          value={view}
          onChange={setPicked}
          items={(Object.keys(VIEW_LABEL) as TimeView[]).map((v) => ({
            value: v,
            label: VIEW_LABEL[v],
          }))}
        />
      </div>
      {r.total.revenue && rows.length > 1 && rows.length <= 62 ? (
        <div className="px-5 pt-6 pb-4">
          <BarChart
            data={rows.map((x) => ({
              key: x.key,
              axis: axis(x),
              value: x.revenue,
              partial: partial(x),
              note: `${name(x)} · ${x.receipts} hóa đơn`,
              label: `${name(x)}: doanh thu ${formatMoney(x.revenue)} đồng, ${x.receipts} hóa đơn`,
            }))}
          />
        </div>
      ) : null}
      <div className="mt-3">
        <ReportTable
          testId="bang-thoi-gian"
          rows={rows}
          rowKey={(x) => x.key}
          columns={columns}
          minWidth={700}
          empty="Chưa có hóa đơn nào trong kỳ."
        />
      </div>
    </Card>
  );
}

/** Bỏ các giờ trống ở đầu và cuối ngày, giữ giờ trống ở giữa. */
function trimHours(rows: TimeRow[]) {
  const has = rows.map((x) => x.receipts > 0);
  const first = has.indexOf(true);
  return first < 0 ? [] : rows.slice(first, has.lastIndexOf(true) + 1);
}

// ───────────────────────────── Nhân viên ─────────────────────────────

function StaffTab({ r }: { r: SalesAnalysis }) {
  const link = useBranchLink();
  const max = maxOf(r.staff, (x) => x.revenue);
  const columns: Column<StaffSalesRow>[] = [
    {
      header: "Nhân viên",
      cell: (x) => <span className="font-semibold">{x.name}</span>,
      total: "Tổng",
    },
    { header: "Đơn phụ trách", cell: (x) => x.receipts, total: r.total.receipts, right: true },
    { header: "Khách", cell: (x) => x.guests, total: r.total.guests, right: true },
    {
      header: "Doanh thu",
      cell: (x) => <b>{formatMoney(x.revenue)}</b>,
      total: formatMoney(r.total.revenue),
      right: true,
    },
    {
      header: "Trung bình / đơn",
      cell: (x) => avg(x.revenue, x.receipts),
      total: avg(r.total.revenue, r.total.receipts),
      right: true,
    },
    {
      header: "Tỷ trọng",
      cell: (x) => <Share part={x.revenue} whole={r.total.revenue} max={max} />,
      total: "",
      right: true,
    },
    {
      header: "Tiền đã thu",
      cell: (x) => formatMoney(x.collected),
      total: formatMoney(r.staff.reduce((a, x) => a + x.collected, 0)),
      right: true,
    },
  ];
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader
        title="Theo nhân viên"
        description="Doanh thu tính cho nhân viên phụ trách đơn. “Tiền đã thu” tính cho người bấm thu tiền."
      />
      <div className="mt-3">
        <ReportTable
          testId="bang-nhan-vien"
          rows={r.staff}
          rowKey={(x) => x.id ?? "-"}
          columns={columns}
          minWidth={820}
        />
      </div>
      <p className="border-t border-line-soft px-5 py-3 text-[13px] text-subtle">
        Hủy món, giảm giá theo từng người xem ở{" "}
        <Link
          href={link(`/quan-ly/bao-cao/huy-giam-hoan?tu=${r.from}&den=${r.to}`)}
          className="font-semibold text-brand-700"
        >
          Hủy món, giảm giá, hoàn tiền
        </Link>
        .
      </p>
    </Card>
  );
}

// ───────────────────────────── Món ─────────────────────────────

interface GroupRow {
  name: string;
  items: number;
  discount: number;
  amount: number;
}

function ItemsTab({ r }: { r: SalesAnalysis }) {
  const [view, setView] = useState<"item" | "group">("item");
  const [group, setGroup] = useState("");
  const groups = useMemo(() => {
    const m = new Map<string, GroupRow>();
    for (const x of r.items) {
      const g = m.get(x.group) ?? { name: x.group, items: 0, discount: 0, amount: 0 };
      g.items += 1;
      g.discount += x.discount;
      g.amount += x.amount;
      m.set(x.group, g);
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  }, [r.items]);
  // Nhóm đang lọc không còn trong kỳ mới thì coi như xem mọi nhóm
  const active = groups.some((g) => g.name === group) ? group : "";
  const rows = active ? r.items.filter((x) => x.group === active) : r.items;
  const sum = (k: "discount" | "amount") => rows.reduce((a, x) => a + x[k], 0);
  const whole = r.total.itemsAmount;
  const itemColumns: Column<ItemSalesRow>[] = [
    {
      header: "Món",
      cell: (x) => <span className="font-semibold">{x.name}</span>,
      total: active ? `Tổng nhóm ${active}` : "Tổng tiền hàng",
    },
    { header: "Nhóm", cell: (x) => x.group, total: "", className: "text-ink-2" },
    {
      header: "Số lượng",
      cell: (x) => `${formatQty(x.qty)} ${x.unit}`,
      total: "",
      right: true,
      className: "whitespace-nowrap",
    },
    {
      header: "Giảm giá món",
      cell: (x) => minus(x.discount),
      total: minus(sum("discount")),
      right: true,
    },
    {
      header: "Thành tiền",
      cell: (x) => <b>{formatMoney(x.amount)}</b>,
      total: formatMoney(sum("amount")),
      right: true,
    },
    {
      header: "Tỷ trọng",
      cell: (x) => <Share part={x.amount} whole={whole} max={maxOf(rows, (y) => y.amount)} />,
      total: "",
      right: true,
    },
  ];
  const groupColumns: Column<GroupRow>[] = [
    {
      header: "Nhóm món",
      cell: (x) => (
        <button
          type="button"
          className="font-semibold text-brand-700 hover:underline"
          onClick={() => {
            setGroup(x.name);
            setView("item");
          }}
        >
          {x.name}
        </button>
      ),
      total: "Tổng tiền hàng",
    },
    { header: "Số món", cell: (x) => x.items, total: r.items.length, right: true },
    {
      header: "Giảm giá món",
      cell: (x) => minus(x.discount),
      total: minus(groups.reduce((a, x) => a + x.discount, 0)),
      right: true,
    },
    {
      header: "Thành tiền",
      cell: (x) => <b>{formatMoney(x.amount)}</b>,
      total: formatMoney(whole),
      right: true,
    },
    {
      header: "Tỷ trọng",
      cell: (x) => <Share part={x.amount} whole={whole} max={maxOf(groups, (y) => y.amount)} />,
      total: "",
      right: true,
    },
  ];
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 px-5 pt-5">
        <div className="min-w-0 flex-1 basis-[300px]">
          <h2 className="text-[17px] font-bold">Theo món</h2>
          <p className="mt-1 text-[13px] text-subtle">
            Thành tiền đã trừ giảm giá từng món, chưa trừ giảm giá cả đơn, chưa cộng thu khác nên
            không bằng doanh thu.
          </p>
        </div>
        {view === "item" ? (
          <Select
            value={active}
            onChange={(e) => setGroup(e.target.value)}
            className="w-auto min-w-[150px]"
            aria-label="Lọc theo nhóm món"
          >
            <option value="">Mọi nhóm</option>
            {groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name}
              </option>
            ))}
          </Select>
        ) : null}
        <Pills
          value={view}
          onChange={setView}
          items={[
            { value: "item", label: "Từng món" },
            { value: "group", label: "Nhóm món" },
          ]}
        />
      </div>
      <div className="mt-3">
        {view === "item" ? (
          <ReportTable
            testId="bang-mon"
            rows={rows}
            rowKey={(x) => `${x.name}-${x.unit}-${x.byWeight}`}
            columns={itemColumns}
            minWidth={820}
          />
        ) : (
          <ReportTable
            testId="bang-nhom-mon"
            rows={groups}
            rowKey={(x) => x.name}
            columns={groupColumns}
          />
        )}
      </div>
    </Card>
  );
}

// ───────────────────────────── Phòng bàn ─────────────────────────────

type PlaceRow = TableSalesRow & { head: boolean };

function TablesTab({ r }: { r: SalesAnalysis }) {
  const { all, options } = useBranchScope();
  const merged = all && options.length > 1;
  // Mỗi khu vực một dòng tổng, dưới là các bàn của khu; mang về, đơn app chỉ có dòng tổng.
  // Xem gộp thì chỉ còn dòng khu vực, cộng các khu trùng tên của mọi chi nhánh.
  const rows = useMemo(() => {
    const areas = new Map<string, { head: PlaceRow; tables: PlaceRow[] }>();
    for (const t of r.tables) {
      const key = t.areaId ?? t.area;
      const a = areas.get(key) ?? {
        head: { ...t, table: null, receipts: 0, guests: 0, revenue: 0, minutes: 0, head: true },
        tables: [],
      };
      for (const k of ["receipts", "guests", "revenue", "minutes"] as const) a.head[k] += t[k];
      if (t.table) a.tables.push({ ...t, head: false });
      areas.set(key, a);
    }
    return [...areas.values()]
      .sort((a, b) => b.head.revenue - a.head.revenue)
      .flatMap((a) => [a.head, ...a.tables]);
  }, [r.tables]);
  const max = maxOf(
    rows.filter((x) => merged || !x.head),
    (x) => x.revenue,
  );
  const columns: Column<PlaceRow>[] = [
    {
      header: merged ? "Khu vực" : "Khu vực, bàn",
      cell: (x) =>
        x.head ? <b>{x.area}</b> : <span className="pl-4 font-semibold">{x.table}</span>,
      total: "Tổng",
    },
    { header: "Hóa đơn", cell: (x) => x.receipts, total: r.total.receipts, right: true },
    { header: "Khách", cell: (x) => x.guests, total: r.total.guests, right: true },
    {
      header: "Doanh thu",
      cell: (x) => <b>{formatMoney(x.revenue)}</b>,
      total: formatMoney(r.total.revenue),
      right: true,
    },
    {
      header: "Trung bình / hóa đơn",
      cell: (x) => avg(x.revenue, x.receipts),
      total: avg(r.total.revenue, r.total.receipts),
      right: true,
    },
    {
      header: "Mở đơn tới lúc thu",
      cell: (x) => (x.receipts ? formatDuration(Math.round(x.minutes / x.receipts)) : "–"),
      total: "",
      right: true,
      className: "whitespace-nowrap",
    },
    {
      header: "Tỷ trọng",
      cell: (x) =>
        x.head && !merged ? (
          <b>{percentText(x.revenue, r.total.revenue)}</b>
        ) : (
          <Share part={x.revenue} whole={r.total.revenue} max={max} />
        ),
      total: "",
      right: true,
    },
  ];
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader
        title={merged ? "Theo khu vực" : "Theo phòng bàn"}
        description={
          merged
            ? "Khu vực trùng tên ở các chi nhánh cộng chung một dòng. Muốn xem từng bàn thì lọc một chi nhánh."
            : "Đơn ngồi nhiều bàn tính cả cho bàn chính; đơn đã chuyển bàn tính cho bàn cuối. Thời gian là trung bình mỗi đơn."
        }
      />
      <div className="mt-3">
        <ReportTable
          testId="bang-phong-ban"
          rows={rows}
          rowKey={(x, n) => `${n}-${x.area}-${x.table}`}
          columns={columns}
          minWidth={820}
          rowClass={(x) => x.head && !merged && "bg-[#fbfaf7]"}
        />
      </div>
    </Card>
  );
}

// ───────────────────────────── Kênh bán ─────────────────────────────

function ChannelsTab({ r }: { r: SalesAnalysis }) {
  const t = r.total;
  const remote = useRemoteReport();
  const link = useBranchLink();
  const hasApp = r.channels.some((c) => c.app);
  const columns: Column<ChannelSalesRow>[] = [
    {
      header: "Kênh",
      cell: (x) => (
        <span className="flex items-center gap-2 font-semibold">
          {x.label}
          {x.app ? <Badge tone="blue">App</Badge> : null}
        </span>
      ),
      total: "Tổng",
    },
    { header: "Hóa đơn", cell: (x) => x.receipts, total: t.receipts, right: true },
    {
      header: "Doanh thu",
      cell: (x) => formatMoney(x.revenue),
      total: formatMoney(t.revenue),
      right: true,
    },
    {
      header: "Hoàn tiền",
      cell: (x) => <Less v={x.refunds} />,
      total: minus(t.refunds),
      right: true,
    },
    {
      header: "Chiết khấu app",
      cell: (x) => <Less v={x.commission} />,
      total: minus(t.commission),
      right: true,
    },
    {
      header: "Phí app",
      cell: (x) => <Less v={x.fee} />,
      total: minus(t.fee),
      right: true,
    },
    {
      header: "Còn lại",
      cell: (x) => <b>{formatMoney(x.remain)}</b>,
      total: <span data-testid="con-lai-kenh">{formatMoney(t.remain)}</span>,
      right: true,
    },
    {
      header: "Còn lại / doanh thu",
      cell: (x) => percentText(x.remain, x.revenue),
      total: percentText(t.remain, t.revenue),
      right: true,
    },
  ];
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader
        title="Theo kênh bán"
        description="Còn lại = doanh thu − tiền hoàn − chiết khấu app − phí app."
      />
      <div className="mt-3">
        <ReportTable
          testId="bang-kenh"
          rows={r.channels}
          rowKey={(x) => x.key}
          columns={columns}
          minWidth={900}
        />
      </div>
      <div className="px-5 pt-4 pb-5">
        <Notice tone="blue">
          Số này chưa trừ giá vốn món, lương và chi phí khác; lãi thật có ở giai đoạn 4, khi có kho
          và định lượng.
          {hasApp && !remote ? (
            <>
              {" "}
              Từng đơn app và tiền đã nhận xem ở{" "}
              <Link href={link("/quan-ly/doi-soat-app")} className="font-bold underline">
                Đối soát app
              </Link>
              .
            </>
          ) : null}
        </Notice>
      </div>
    </Card>
  );
}
