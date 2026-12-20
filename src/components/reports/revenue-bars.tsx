import { formatDayKey, formatMoney } from "@/lib/format";
import { WEEKDAY_SHORT, weekdayOf } from "@/modules/reports/ops-shared";
import { BarChart } from "./bar-chart";

// Doanh thu 14 ngày bán hàng (1B.5.4), hôm nay là cột xanh vì còn đang bán.

export function RevenueBars({
  data,
}: {
  data: { day: string; revenue: number; receipts: number; partial: boolean }[];
}) {
  const weekday = (day: string) => WEEKDAY_SHORT[weekdayOf(day)];
  return (
    <div>
      <BarChart
        data={data.map((d) => ({
          key: d.day,
          axis: `${Number(d.day.slice(8))}/${Number(d.day.slice(5, 7))}`,
          value: d.revenue,
          partial: d.partial,
          note: `${d.partial ? "Hôm nay, tới lúc này · " : ""}${weekday(d.day)} ${formatDayKey(d.day).slice(0, 5)} · ${d.receipts} hóa đơn`,
          label: `${weekday(d.day)} ${formatDayKey(d.day)}: doanh thu ${formatMoney(d.revenue)} đồng, ${d.receipts} hóa đơn${d.partial ? ", hôm nay đang bán" : ""}`,
        }))}
      />
      {/* Bảng số liệu cho trình đọc màn hình và khi in */}
      <div className="sr-only">
        <table>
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
    </div>
  );
}
