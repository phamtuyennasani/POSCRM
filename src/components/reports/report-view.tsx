"use client";

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { formatMoney, formatQty, formatSigned, formatTime } from "@/lib/format";
import { CASH_KIND_LABEL } from "@/modules/shifts/shared";
import type { ReportItem, SalesReport, SalesSums } from "@/modules/reports/shared";

// Hiển thị báo cáo ngày, báo cáo ca (1B.5.2, 1B.5.3). Dùng cho màn hình và bản in A4. Báo cáo gộp nhiều chi
// nhánh (có `sums`) thì ca, phiếu thu chi, đơn hủy hiện số cộng lại chứ không liệt kê từng dòng (quyết định 152).

export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-card border border-line bg-white p-4 shadow-lift break-inside-avoid sm:p-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Kpi({
  label,
  value,
  hint,
  dark,
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  dark?: boolean;
  tone?: "danger";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "@container min-w-0 rounded-card p-4 shadow-lift",
        dark ? "bg-brand-950 text-white" : "border border-line bg-white",
        className,
      )}
    >
      <div className={cn("text-[13px]", dark ? "text-white/85" : "text-subtle")}>{label}</div>
      <div
        className={cn(
          "num mt-2 text-[clamp(1.25rem,11.5cqw,1.875rem)] leading-tight font-semibold wrap-anywhere",
          tone === "danger" && "text-danger-700",
        )}
      >
        {value}
      </div>
      {hint ? (
        <div className={cn("mt-1 text-xs", dark ? "text-white/85" : "text-subtle")}>{hint}</div>
      ) : null}
    </div>
  );
}

function Line({
  label,
  value,
  strong,
  muted,
  danger,
}: {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  muted?: boolean;
  danger?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex justify-between gap-3 text-sm",
        strong && "font-bold",
        muted && "text-ink-2",
      )}
    >
      <span className="min-w-0">{label}</span>
      <span
        className={cn("num shrink-0 whitespace-nowrap text-right", danger && "text-danger-700")}
      >
        {value}
      </span>
    </div>
  );
}

const minus = (n: number) => (n ? `−${formatMoney(n)}` : "0");

export function qtyText(i: { qty: number; unit: string; byWeight: boolean }) {
  return i.byWeight ? `${formatQty(i.qty)} ${i.unit}` : formatQty(i.qty);
}

/** Bảng hàng hóa bán ra: số lượng, thành tiền, số lượng hủy. */
export function ItemsTable({ items, limit }: { items: ReportItem[]; limit?: number }) {
  const list = limit ? items.filter((i) => i.qty > 0).slice(0, limit) : items;
  if (!list.length) return <p className="text-[13px] text-subtle">Chưa bán món nào.</p>;
  return (
    <div className="thin-scroll overflow-x-auto">
      <table className="num w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-subtle">
            {limit ? <th className="w-8 py-2 font-semibold">#</th> : null}
            <th className="py-2 pr-3 font-semibold">Món</th>
            <th className="py-2 pr-3 text-right font-semibold">Số lượng</th>
            <th className="py-2 pr-3 text-right font-semibold">Thành tiền</th>
            {limit ? null : <th className="py-2 text-right font-semibold">Hủy</th>}
          </tr>
        </thead>
        <tbody>
          {list.map((i, n) => (
            <tr key={`${i.name}-${i.unit}`} className="border-b border-line-soft last:border-0">
              {limit ? <td className="py-2 text-subtle">{n + 1}</td> : null}
              <th scope="row" className="py-2 pr-3 text-left font-semibold">
                {i.name}
              </th>
              <td className="py-2 pr-3 text-right">{i.qty ? qtyText(i) : "0"}</td>
              <td className="py-2 pr-3 text-right font-semibold">{formatMoney(i.amount)}</td>
              {limit ? null : (
                <td
                  className={cn(
                    "py-2 text-right",
                    i.cancelledQty ? "text-danger-700" : "text-subtle",
                  )}
                >
                  {i.cancelledQty ? qtyText({ ...i, qty: i.cancelledQty }) : "0"}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Hủy món theo lý do và từng lần hủy. */
export function Cancellations({ r, detail = true }: { r: SalesReport; detail?: boolean }) {
  const c = r.cancels;
  const orders = r.sums?.cancelledOrders ?? r.cancelledOrders.length;
  if (!c.count && !orders)
    return <p className="text-[13px] text-subtle">Không có món nào bị hủy sau khi gửi bếp.</p>;
  const max = Math.max(...c.byReason.map((x) => x.count), 1);
  return (
    <div className="flex flex-col gap-3">
      {c.byReason.map((x) => (
        <div key={x.reason} className="grid grid-cols-[minmax(0,1fr)_110px] items-center gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{x.reason}</div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-sunk-2">
              <div
                className="h-full rounded-full bg-danger-600"
                style={{ width: `${Math.max(6, (x.count / max) * 100)}%` }}
              />
            </div>
          </div>
          <div className="num text-right text-[13px]">
            <b>{x.count} lần</b>
            <div className="text-subtle">{formatMoney(x.amount)}</div>
          </div>
        </div>
      ))}
      {c.afterProvisional ? (
        <Notice tone="red">
          {c.afterProvisional} lần hủy món <b>sau khi đã in tạm tính</b>. Xem kỹ ai hủy, ai duyệt.
        </Notice>
      ) : null}
      {detail && c.lines.length ? (
        <div className="thin-scroll overflow-x-auto">
          <table className="num w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-xs text-subtle">
                <th className="py-2 pr-2 font-semibold">Lúc</th>
                <th className="py-2 pr-2 font-semibold">Bàn</th>
                <th className="py-2 pr-2 font-semibold">Món</th>
                <th className="py-2 pr-2 text-right font-semibold">Giá trị</th>
                <th className="py-2 font-semibold">Người hủy · duyệt</th>
              </tr>
            </thead>
            <tbody>
              {c.lines.map((l, i) => (
                <tr key={i} className="border-b border-line-soft last:border-0">
                  <td className="py-1.5 pr-2">{formatTime(l.at)}</td>
                  <td className="py-1.5 pr-2">{l.label}</td>
                  <td className="py-1.5 pr-2">
                    {formatQty(l.qty)} {l.name}
                    <span className="block text-subtle">{l.reason}</span>
                  </td>
                  <td className="py-1.5 pr-2 text-right">{formatMoney(l.amount)}</td>
                  <td className="py-1.5">
                    {l.by ?? "—"}
                    {l.approvedBy ? ` · ${l.approvedBy} duyệt` : ""}
                    {l.afterProvisional ? (
                      <Badge tone="red" className="ml-1">
                        sau tạm tính
                      </Badge>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {r.sums ? (
        <p className="text-[13px] text-subtle">
          {orders ? <b className="text-ink">{orders} đơn hủy cả đơn. </b> : null}
          {detail ? "Từng lần hủy xem ở báo cáo Hủy món, giảm giá, hoàn tiền." : null}
        </p>
      ) : orders ? (
        <div className="text-[13px]">
          <b>{orders} đơn hủy:</b>{" "}
          {r.cancelledOrders
            .slice(0, detail ? undefined : 3)
            .map((o) => `${o.label} (${o.code}) · ${o.reason ?? "không ghi lý do"}`)
            .join("; ")}
          {!detail && orders > 3 ? ` và ${orders - 3} đơn khác (xem ở Báo cáo)` : ""}
        </div>
      ) : null}
    </div>
  );
}

/** Ca của mọi chi nhánh cộng lại. */
function ShiftSums({ s }: { s: SalesSums["shifts"] }) {
  return (
    <>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
        {(
          [
            ["Số ca", s.open ? `${s.count} · ${s.open} đang mở` : s.count],
            ["Hóa đơn", s.receipts],
            ["Doanh thu", formatMoney(s.revenue)],
            ["Tiền mặt lý thuyết", formatMoney(s.expectedCash)],
            ["Ca đếm tiền bị lệch", s.off],
            ["Tổng chênh lệch", formatSigned(s.difference)],
          ] as [string, ReactNode][]
        ).map(([label, value], i) => (
          <div key={label}>
            <dt className="text-[13px] text-subtle">{label}</dt>
            <dd
              className={cn(
                "num mt-0.5 text-lg font-semibold",
                i > 3 && (s.off ? "text-danger-700" : "text-brand-700"),
              )}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-[13px] text-subtle print:hidden">
        Từng ca xem ở mục Theo ca, chọn chi nhánh trước.
      </p>
    </>
  );
}

export function ReportView({ r }: { r: SalesReport }) {
  const { sums } = r;
  const vouchers = (kind: "IN" | "OUT") =>
    sums
      ? sums.vouchers.reduce((n, v) => n + (v.kind === kind ? v.count : 0), 0)
      : r.vouchers.list.filter((v) => v.kind === kind).length;
  const avg = r.receipts ? Math.round(r.revenue / r.receipts) : 0;
  const discount = r.itemDiscount + r.orderDiscount;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        <Kpi
          dark
          label="Doanh thu"
          value={<span data-testid="doanh-thu-bao-cao">{formatMoney(r.revenue)}đ</span>}
          hint={
            r.refunds.count
              ? `Hoàn ${formatMoney(r.refunds.amount)}đ · thuần ${formatMoney(r.netRevenue)}đ`
              : r.taxTotal
                ? `Gồm thuế GTGT ${formatMoney(r.taxTotal)}đ`
                : undefined
          }
        />
        <Kpi label="Hóa đơn · khách" value={`${r.receipts} · ${r.guests}`} />
        <Kpi label="Trung bình / hóa đơn" value={`${formatMoney(avg)}đ`} />
        <Kpi
          label="Giảm giá · hủy món"
          value={`${formatMoney(discount)} · ${r.cancels.count}`}
          hint={`${r.discountCount} lần giảm giá · hủy ${formatMoney(r.cancels.amount)}đ`}
          tone={r.cancels.afterProvisional ? "danger" : undefined}
        />
      </div>

      {r.open && r.open.orders ? (
        <Notice tone="gold">
          Đang mở {r.open.orders} đơn · {r.open.guests} khách · {formatMoney(r.open.amount)}đ
          {r.open.paid ? ` (đã thu trước ${formatMoney(r.open.paid)}đ)` : ""}. Chưa tính vào doanh
          thu cho tới khi thu đủ tiền.
        </Notice>
      ) : null}

      <div className="flex flex-wrap gap-4">
        <Section title="Theo hình thức thanh toán" className="flex-[1_1_300px]">
          {r.byMethod.length ? (
            r.byMethod.map((m) => (
              <Line
                key={`${m.kind}-${m.name}`}
                label={
                  <>
                    {m.name}
                    {m.kind === "APP" ? " · không vào két" : ""}{" "}
                    <span className="text-subtle">· {m.count} lần</span>
                  </>
                }
                value={<b>{formatMoney(m.amount)}</b>}
              />
            ))
          ) : (
            <p className="text-[13px] text-subtle">Chưa có hóa đơn nào.</p>
          )}
          <div className="h-px bg-line-soft" />
          {r.byType.map((t) => (
            <Line
              key={t.type}
              muted
              label={`${t.label} · ${t.count} hóa đơn`}
              value={formatMoney(t.amount)}
            />
          ))}
          {r.surcharge ? (
            <Line muted label="Thu khác đã thu" value={formatMoney(r.surcharge)} />
          ) : null}
          <Line
            muted
            label={`Phiếu thu · ${vouchers("IN")} phiếu`}
            value={r.vouchers.in ? `+${formatMoney(r.vouchers.in)}` : "0"}
          />
          <Line
            muted
            label={`Phiếu chi · ${vouchers("OUT")} phiếu`}
            value={minus(r.vouchers.out)}
            danger={r.vouchers.out > 0}
          />
        </Section>

        <Section title="Tổng hợp" className="flex-[1_1_300px]">
          <Line muted label="Tiền hàng" value={formatMoney(r.gross)} />
          <Line muted label="Giảm giá món" value={minus(r.itemDiscount)} />
          <Line muted label="Giảm giá cả đơn" value={minus(r.orderDiscount)} />
          <Line muted label="Thu khác" value={formatSigned(r.surcharge)} />
          {r.taxAdded ? (
            <Line muted label="Thuế cộng thêm" value={formatSigned(r.taxAdded)} />
          ) : null}
          <Line muted label="Làm tròn" value={formatSigned(r.rounding)} />
          <div className="h-px bg-line-soft" />
          <Line strong label="Doanh thu" value={formatMoney(r.revenue)} />
          <Line muted label="Trong đó thuế GTGT" value={formatMoney(r.taxTotal)} />
          {r.refunds.count ? (
            <>
              <div className="h-px bg-line-soft" />
              {r.refunds.byMethod.map((m) => (
                <Line
                  key={`${m.kind}-${m.name}`}
                  muted
                  label={`Hoàn ${m.name.toLowerCase()} · ${m.count} phiếu`}
                  value={minus(m.amount)}
                  danger
                />
              ))}
              <Line
                strong
                label="Doanh thu thuần"
                value={<span data-testid="doanh-thu-thuan">{formatMoney(r.netRevenue)}</span>}
              />
            </>
          ) : null}
        </Section>

        {r.cash ? (
          <Section title="Tiền mặt trong két" className="flex-[1_1_300px]">
            <Line muted label="Tiền đầu ca" value={formatMoney(r.cash.openingCash)} />
            <Line muted label="+ Thu tiền mặt" value={formatMoney(r.cash.cashSales)} />
            {r.cash.cashVoids ? (
              <Line
                muted
                label="− Hủy khoản tiền mặt ca trước"
                value={minus(r.cash.cashVoids)}
                danger
              />
            ) : null}
            {r.cash.cashRefunds ? (
              <Line
                muted
                label="− Hoàn tiền mặt cho khách"
                value={minus(r.cash.cashRefunds)}
                danger
              />
            ) : null}
            <Line muted label="+ Phiếu thu" value={formatMoney(r.cash.cashIn)} />
            <Line
              muted
              label="− Phiếu chi"
              value={minus(r.cash.cashOut)}
              danger={r.cash.cashOut > 0}
            />
            <div className="h-px bg-line-soft" />
            <Line strong label="Tiền mặt lý thuyết" value={formatMoney(r.cash.expectedCash)} />
            {r.cash.countedCash != null ? (
              <>
                <Line muted label="Tiền đếm được" value={formatMoney(r.cash.countedCash)} />
                <Line
                  label="Chênh lệch"
                  value={<b>{formatSigned(r.cash.difference ?? 0)}</b>}
                  danger={!!r.cash.difference}
                />
                {r.cash.diffReason ? (
                  <p className="text-[13px] text-ink-2">Lý do: {r.cash.diffReason}</p>
                ) : null}
              </>
            ) : (
              <p className="text-[13px] text-subtle">Ca đang mở: số liệu tới lúc xem.</p>
            )}
          </Section>
        ) : null}
      </div>

      {r.kind === "day" ? (
        <Section title={sums ? "Các ca trong ngày" : "Theo ca"}>
          {sums ? (
            sums.shifts.count ? (
              <ShiftSums s={sums.shifts} />
            ) : (
              <p className="text-[13px] text-subtle">Ngày này chưa mở ca nào.</p>
            )
          ) : r.shifts.length ? (
            <div className="thin-scroll overflow-x-auto">
              <table className="num w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-subtle">
                    <th className="py-2 pr-3 font-semibold">Ca</th>
                    <th className="py-2 pr-3 font-semibold">Thu ngân</th>
                    <th className="py-2 pr-3 text-right font-semibold">Hóa đơn</th>
                    <th className="py-2 pr-3 text-right font-semibold">Doanh thu</th>
                    <th className="py-2 pr-3 text-right font-semibold">Tiền mặt lý thuyết</th>
                    <th className="py-2 text-right font-semibold">Chênh lệch</th>
                  </tr>
                </thead>
                <tbody>
                  {r.shifts.map((s) => (
                    <tr key={s.id} className="border-b border-line-soft last:border-0">
                      <th scope="row" className="py-2 pr-3 text-left font-semibold">
                        {s.name.split(" · ")[0]} · {formatTime(s.openedAt)}–
                        {s.closedAt ? formatTime(s.closedAt) : "đang mở"}
                      </th>
                      <td className="py-2 pr-3">
                        {s.openedBy}
                        {s.closedBy && s.closedBy !== s.openedBy ? ` → ${s.closedBy}` : ""}
                      </td>
                      <td className="py-2 pr-3 text-right">{s.receipts}</td>
                      <td className="py-2 pr-3 text-right font-semibold">
                        {formatMoney(s.revenue)}
                      </td>
                      <td className="py-2 pr-3 text-right">{formatMoney(s.expectedCash)}</td>
                      <td
                        className={cn(
                          "py-2 text-right font-semibold",
                          s.difference ? "text-danger-700" : "text-brand-700",
                        )}
                      >
                        {s.difference == null ? "—" : formatSigned(s.difference)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[13px] text-subtle">Ngày này chưa mở ca nào.</p>
          )}
        </Section>
      ) : null}

      <div className="flex flex-wrap gap-4">
        <Section title="Hủy món theo lý do" className="flex-[3_1_420px]">
          <Cancellations r={r} />
        </Section>
        <Section title="Phiếu thu, phiếu chi" className="flex-[2_1_300px]">
          {sums?.vouchers.length ? (
            <div className="flex flex-col">
              {sums.vouchers.map((v) => (
                <div
                  key={v.kind + v.category}
                  className="flex items-baseline gap-2 border-b border-line-soft py-2 text-sm last:border-0"
                >
                  <Badge tone={v.kind === "OUT" ? "red" : "green"}>{CASH_KIND_LABEL[v.kind]}</Badge>
                  <span className="min-w-0 flex-1">
                    {v.category} <span className="text-subtle">· {v.count} phiếu</span>
                  </span>
                  <span
                    className={cn(
                      "num font-semibold",
                      v.kind === "OUT" ? "text-danger-700" : "text-brand-700",
                    )}
                  >
                    {v.kind === "OUT" ? "−" : "+"}
                    {formatMoney(v.amount)}
                  </span>
                </div>
              ))}
            </div>
          ) : r.vouchers.list.length ? (
            <div className="flex flex-col">
              {r.vouchers.list.map((v) => (
                <div
                  key={v.code}
                  className="flex items-baseline gap-2 border-b border-line-soft py-2 text-sm last:border-0"
                >
                  <Badge tone={v.kind === "OUT" ? "red" : "green"}>{v.code}</Badge>
                  <span className="min-w-0 flex-1">
                    {v.category}
                    <span className="block text-xs text-subtle">
                      {CASH_KIND_LABEL[v.kind]} · {formatTime(v.at)} · {v.by}
                      {v.person ? ` · ${v.person}` : ""}
                      {v.note ? ` · ${v.note}` : ""}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "num font-semibold",
                      v.kind === "OUT" ? "text-danger-700" : "text-brand-700",
                    )}
                  >
                    {v.kind === "OUT" ? "−" : "+"}
                    {formatMoney(v.amount)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-subtle">Không có phiếu thu chi.</p>
          )}
        </Section>
      </div>

      <Section
        title="Hàng hóa bán ra"
        aside={
          <span className="text-xs text-subtle">
            Thành tiền sau giảm giá từng món, trước giảm giá cả đơn
          </span>
        }
      >
        <ItemsTable items={r.items} />
      </Section>
    </div>
  );
}
