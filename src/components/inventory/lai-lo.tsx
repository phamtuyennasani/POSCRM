"use client";
import { useState } from "react";
import { ExportLink } from "@/components/admin/export-link";
import { chipClass } from "@/components/ui/tabs";
import Link from "next/link";
import { formatDayKey } from "@/lib/format";
import { PageHeader } from "@/components/admin/page-header";
import { Card, Notice, Empty } from "@/components/ui/card";
import { useBranchLink } from "@/lib/client/branch-scope";
import { Grid, Stats, Period, Pending, Tabs, qty, money, vnd, url, type Money } from "./common";
import type { Profit } from "@/modules/inventory/reports";
const rate = (v: number, s: number) =>
  s > 0 ? ((v * 100) / s).toLocaleString("vi-VN", { maximumFractionDigits: 1 }) + "%" : "—";
export function Income({
  d,
  p,
  period,
}: {
  d: Omit<Money, "funds" | "entries" | "places">;
  p: Profit;
  period: number;
}) {
  const [tab, set] = useState(0);
  const link = useBranchLink();
  const month = Number(d.today.slice(5, 7));
  const metrics = tab === 1 ? p.items : tab === 2 ? p.groups : p.channels;
  const rows: [string, number, boolean?][] = [
    ["Doanh thu sau hoàn", p.revenue, true],
    ...(p.keptDeposits ? [["Trong đó có cọc giữ lại", p.keptDeposits] as [string, number]] : []),
    ["Giá vốn hàng bán", -p.cogs],
    ["Lãi gộp", p.revenue - p.cogs, true],
    ["Chiết khấu, phí app", -p.app],
    ...p.other.map((o) => [o.name, o.value] as [string, number]),
    ["Hủy, hao hụt và dùng nội bộ", -p.waste],
    ["Lợi nhuận", p.profit, true],
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        title="Lãi lỗ"
        crumbs={["Tài chính", "Lãi lỗ"]}
        description={formatDayKey(d.from) + " – " + formatDayKey(d.to)}
        actions={
          <>
            <div className="ui-pills flex gap-2">
              {["Tháng", "Quý", "Năm"].map((s, k) => {
                const m = [month, Math.floor((month - 1) / 3) * 3 + 1, 1][k];
                const from = d.today.slice(0, 5) + String(m).padStart(2, "0") + "-01";
                return (
                  <Link
                    key={s}
                    aria-current={
                      k === period && from === d.from && d.to === d.today ? "page" : undefined
                    }
                    className={chipClass(k === period && from === d.from && d.to === d.today)}
                    href={link("?from=" + from + "&to=" + d.today + "&period=" + k)}
                  >
                    {s}
                  </Link>
                );
              })}
            </div>
            {d.access.export && (
              <ExportLink href={url + "?excel=profit&from=" + d.from + "&to=" + d.to} />
            )}
          </>
        }
      />
      <Pending d={d} />
      {p.missing > 0 && (
        <Notice>Còn {p.missing} dòng bán chưa có giá vốn trên sổ. Lợi nhuận đang tạm tính.</Notice>
      )}
      <Stats
        rows={[
          ["Doanh thu sau hoàn", vnd(p.revenue)],
          ["Tỷ lệ giá vốn", rate(p.cogs, p.revenue)],
          [
            "Lợi nhuận",
            <span key="net" className={p.profit < 0 ? "text-danger-700" : "text-brand-700"}>
              {vnd(p.profit)}
            </span>,
          ],
          ["Tỷ suất lợi nhuận", rate(p.profit, p.revenue)],
        ]}
      />
      <Tabs
        items={["Lãi lỗ theo kỳ", "Hiệu quả thực đơn", "Lãi theo nhóm", "Lãi theo kênh"]}
        tab={tab}
        set={set}
      />
      <Card className="space-y-4 p-5">
        <Period d={d} />
        {tab === 0 ? (
          <>
            <Grid numeric={[1, 2]} labels={["Khoản mục", "Giá trị (đ)", "Tỷ lệ doanh thu"]}>
              {rows.map(([name, value, b], k) => (
                <tr key={k} className={b ? "font-bold" : ""}>
                  <td>{name}</td>
                  <td
                    className={
                      k === rows.length - 1
                        ? value < 0
                          ? "text-danger-700"
                          : "text-brand-700"
                        : ""
                    }
                  >
                    {money(value || 0)}
                  </td>
                  <td>{rate(value, p.revenue)}</td>
                </tr>
              ))}
            </Grid>
            <Notice>
              Doanh thu theo tổng hóa đơn đã thu đủ trừ hoàn tiền. Chỉ phiếu thu chi được đánh dấu
              mới tính vào lãi lỗ. Chuyển quỹ và trả nợ không tính là chi phí.
            </Notice>
          </>
        ) : metrics.length ? (
          <Grid
            numeric={tab === 3 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]}
            labels={[
              ["", "Món", "Nhóm", "Kênh"][tab],
              tab === 3 ? "Số đơn" : "Số lượng",
              "Doanh thu",
              "Giá vốn",
              ...(tab === 3 ? ["Phí app"] : []),
              "Lãi",
              "Tỷ suất",
              ...(tab === 1 ? ["Hiệu quả"] : []),
            ]}
          >
            {metrics.map((r, k) => (
              <tr key={k}>
                <td className="font-semibold">{r.name}</td>
                <td>{tab === 3 ? r.qty : qty(r.qty)}</td>
                <td>{money(r.revenue)}</td>
                <td>{money(r.cogs)}</td>
                {tab === 3 && <td>{money(r.fees)}</td>}
                <td className={r.profit < 0 ? "text-danger-700" : "font-semibold text-brand-700"}>
                  {money(r.profit)}
                </td>
                <td>{rate(r.profit, r.revenue)}</td>
                {tab === 1 && <td>{p.items[k].rating}</td>}
              </tr>
            ))}
          </Grid>
        ) : (
          <Empty title="Chưa có doanh thu trong kỳ" />
        )}
      </Card>
    </div>
  );
}
