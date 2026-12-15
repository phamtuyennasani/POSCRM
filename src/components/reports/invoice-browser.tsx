"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Download, Printer, Search, X } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, Empty, Notice } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { formatDayKey, formatMoney, formatQty, formatShortDate, formatTime } from "@/lib/format";
import { toMilli } from "@/lib/quantity";
import {
  addDays,
  INVOICE_STATUS_LABEL,
  METHOD_KIND_LABEL,
  METHOD_KINDS,
  ORDER_TYPE_LABEL,
  type InvoiceList,
  type InvoiceRow,
  type InvoiceStatus,
} from "@/modules/reports/shared";
import type { InvoiceDetail } from "@/modules/reports/invoices";

// Danh sách hóa đơn (1B.5.1, KE-HOACH 5.8): lọc, xem chi tiết, in lại, xuất Excel.

type Preset = "today" | "yesterday" | "7d" | "custom";

const STATUS_TONE: Record<InvoiceStatus, Tone> = {
  COMPLETED: "green",
  CANCELLED: "red",
  MERGED: "blue",
};

export interface InvoiceBrowserProps {
  own: boolean;
  canReprint: boolean;
  staff: { id: string; name: string }[];
  tables: { id: string; name: string }[];
}

export function InvoiceBrowser({ own, canReprint, staff, tables }: InvoiceBrowserProps) {
  const [today, setToday] = useState<string | null>(null);
  const [preset, setPreset] = useState<Preset>("today");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [q, setQ] = useState("");
  const [shiftId, setShiftId] = useState("");
  const [tableId, setTableId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [data, setData] = useState<InvoiceList | null>(null);
  const [more, setMore] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [shifts, setShifts] = useState<{ id: string; name: string; openedBy: string }[]>([]);

  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (range) {
      p.set("from", range.from);
      p.set("to", range.to);
    }
    if (q.trim()) p.set("q", q.trim());
    if (shiftId) p.set("shiftId", shiftId);
    if (tableId) p.set("tableId", tableId);
    if (staffId) p.set("staffId", staffId);
    if (method) p.set("method", method);
    if (status) p.set("status", status);
    return p;
  }, [range, q, shiftId, tableId, staffId, method, status]);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(
      () => {
        setLoading(true);
        apiFetch<InvoiceList>(`/api/invoices?${params}`)
          .then((r) => {
            if (!alive) return;
            setData(r);
            setMore([]);
            setToday(r.today);
            if (!range) setRange({ from: r.from, to: r.to });
          })
          .catch((e) => toast.error("Không tải được hóa đơn", errorMessage(e)))
          .finally(() => alive && setLoading(false));
      },
      q ? 300 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // Ca trong khoảng ngày đang xem, để lọc theo ca
  useEffect(() => {
    if (!range) return;
    let alive = true;
    apiFetch<{ shifts: { id: string; name: string; openedBy: string }[] }>(
      `/api/shifts?from=${range.from}&to=${range.to}`,
    )
      .then((r) => alive && setShifts(r.shifts))
      .catch(() => alive && setShifts([]));
    return () => {
      alive = false;
    };
  }, [range]);

  function pick(p: Preset) {
    setPreset(p);
    if (!today || p === "custom") return;
    const from =
      p === "today" ? today : p === "yesterday" ? addDays(today, -1) : addDays(today, -6);
    const to = p === "yesterday" ? from : today;
    setRange({ from, to });
    setShiftId("");
  }

  async function loadMore() {
    if (!data) return;
    const p = new URLSearchParams(params);
    p.set("offset", String(data.rows.length + more.length));
    try {
      const r = await apiFetch<InvoiceList>(`/api/invoices?${p}`);
      setMore((m) => [...m, ...r.rows]);
    } catch (e) {
      toast.error("Không tải thêm được", errorMessage(e));
    }
  }

  const rows = [...(data?.rows ?? []), ...more];
  const multiDay = !!range && range.from !== range.to;
  const exportHref = `/api/invoices?${new URLSearchParams([...params, ["export", "xlsx"]])}`;
  const chip = (active: boolean) =>
    cn(
      "h-9 rounded-full border px-3.5 text-[13px] font-semibold whitespace-nowrap",
      active ? "border-brand-950 bg-brand-950 text-white" : "border-line-2 bg-white hover:bg-sunk",
    );

  return (
    <div className="flex flex-wrap items-start gap-4">
      <Card className="min-w-0 flex-[2_1_620px] overflow-hidden">
        <div className="flex flex-col gap-3 px-5 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-[11px] border border-line-2 px-3 sm:max-w-[260px]">
              <Search size={15} className="text-subtle" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Mã hóa đơn, bàn, khách"
                aria-label="Tìm hóa đơn"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </label>
            {(
              [
                ["today", "Hôm nay"],
                ["yesterday", "Hôm qua"],
                ["7d", "7 ngày"],
                ["custom", "Chọn ngày"],
              ] as const
            ).map(([p, label]) => (
              <button key={p} type="button" className={chip(preset === p)} onClick={() => pick(p)}>
                {label}
              </button>
            ))}
            <a
              href={exportHref}
              className="ml-auto inline-flex h-10 items-center gap-2 rounded-[11px] border border-line-2 bg-white px-3.5 text-sm font-semibold hover:bg-sunk"
            >
              <Download size={16} /> Xuất Excel
            </a>
          </div>
          {preset === "custom" && range ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-subtle">Ngày bán hàng từ</span>
              <Input
                type="date"
                value={range.from}
                max={today ?? undefined}
                onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })}
                className="h-10 w-[160px]"
                aria-label="Từ ngày"
              />
              <span className="text-subtle">đến</span>
              <Input
                type="date"
                value={range.to}
                max={today ?? undefined}
                onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })}
                className="h-10 w-[160px]"
                aria-label="Đến ngày"
              />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Select
              value={shiftId}
              onChange={(e) => setShiftId(e.target.value)}
              className="h-10 w-auto min-w-[150px]"
              aria-label="Lọc theo ca"
            >
              <option value="">Mọi ca</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.openedBy}
                </option>
              ))}
            </Select>
            <Select
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
              className="h-10 w-auto min-w-[130px]"
              aria-label="Lọc theo bàn"
            >
              <option value="">Mọi bàn</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
            {!own ? (
              <Select
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
                className="h-10 w-auto min-w-[150px]"
                aria-label="Lọc theo nhân viên"
              >
                <option value="">Mọi nhân viên</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <Select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="h-10 w-auto min-w-[150px]"
              aria-label="Lọc theo hình thức"
            >
              <option value="">Mọi hình thức</option>
              {METHOD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {METHOD_KIND_LABEL[k]}
                </option>
              ))}
            </Select>
            {!own ? (
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="h-10 w-auto min-w-[140px]"
                aria-label="Lọc theo trạng thái"
              >
                <option value="">Mọi trạng thái</option>
                {Object.entries(INVOICE_STATUS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            ) : null}
          </div>
          {data ? (
            <div className="num flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[13px] text-subtle">
              <span>
                <b className="text-base text-ink" data-testid="so-hoa-don">
                  {data.summary.receipts}
                </b>{" "}
                hóa đơn
              </span>
              <span>
                Doanh thu{" "}
                <b className="text-base text-brand-700" data-testid="doanh-thu-hoa-don">
                  {formatMoney(data.summary.revenue)}đ
                </b>
              </span>
              <span>
                {[
                  data.summary.cancelled ? `${data.summary.cancelled} đơn hủy` : null,
                  data.summary.merged ? `${data.summary.merged} đơn ghép` : null,
                  data.summary.einvoicePending
                    ? `${data.summary.einvoicePending} hóa đơn điện tử chờ gửi`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="ml-auto">
                {range
                  ? range.from === range.to
                    ? `Ngày bán hàng ${formatDayKey(range.from)}`
                    : `${formatDayKey(range.from)} – ${formatDayKey(range.to)}`
                  : ""}
              </span>
            </div>
          ) : null}
        </div>
        {!data ? (
          <Empty title="Đang tải…" />
        ) : rows.length === 0 ? (
          <Empty title={loading ? "Đang tải…" : "Không có hóa đơn nào"}>
            {own
              ? "Bạn chỉ xem được hóa đơn của ca mình mở hoặc kết."
              : "Đổi ngày hoặc bỏ bớt bộ lọc."}
          </Empty>
        ) : (
          <div className="thin-scroll mt-3 overflow-x-auto">
            <table className="w-full min-w-[660px] text-sm">
              <thead>
                <tr className="border-y border-line-soft bg-[#faf9f6] text-left text-xs whitespace-nowrap text-subtle">
                  <th className="px-5 py-2.5 font-semibold">Mã</th>
                  <th className="px-3 py-2.5 font-semibold">Giờ</th>
                  <th className="px-3 py-2.5 font-semibold">Bàn · loại</th>
                  <th className="px-3 py-2.5 font-semibold">Thu ngân</th>
                  <th className="px-3 py-2.5 font-semibold">Hình thức</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Tổng</th>
                  <th className="px-5 py-2.5 font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const done = r.status === "COMPLETED";
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setSelected(r.id)}
                      aria-selected={selected === r.id}
                      className={cn(
                        "cursor-pointer border-b border-line-soft last:border-0",
                        selected === r.id ? "bg-brand-50" : "hover:bg-[#fbfaf7]",
                      )}
                    >
                      <td
                        className={cn(
                          "px-5 py-3 font-semibold whitespace-nowrap",
                          !done && "text-subtle",
                        )}
                      >
                        {r.code}
                      </td>
                      <td className="num px-3 py-3 whitespace-nowrap">
                        {multiDay ? `${formatShortDate(r.closedAt)} ` : ""}
                        {formatTime(r.closedAt)}
                      </td>
                      <td className="px-3 py-3">
                        {r.label}
                        {r.type === "DINE_IN" && r.guests ? (
                          <span className="text-subtle"> · {r.guests} khách</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">{r.cashier ?? "—"}</td>
                      <td className={cn("px-3 py-3", !done && "text-subtle")}>
                        {r.methods.length ? r.methods.join(" + ") : "—"}
                      </td>
                      <td
                        className={cn(
                          "num px-3 py-3 text-right font-semibold",
                          !done && "text-subtle line-through",
                        )}
                      >
                        {formatMoney(r.total)}
                      </td>
                      <td className="px-5 py-3">
                        <Badge tone={STATUS_TONE[r.status]}>{INVOICE_STATUS_LABEL[r.status]}</Badge>
                        {!done && r.note ? (
                          <span className="mt-0.5 block text-xs text-subtle">{r.note}</span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex items-center justify-between border-t border-line-soft px-5 py-3 text-[13px] text-subtle">
              <span>
                Hiển thị {rows.length} / {data.total}
              </span>
              {rows.length < data.total ? (
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  className="font-bold text-brand-700"
                >
                  Xem thêm
                </button>
              ) : null}
            </div>
          </div>
        )}
      </Card>
      <InvoicePanel id={selected} canReprint={canReprint} onClose={() => setSelected(null)} />
    </div>
  );
}

function InvoicePanel({
  id,
  canReprint,
  onClose,
}: {
  id: string | null;
  canReprint: boolean;
  onClose: () => void;
}) {
  const [d, setD] = useState<InvoiceDetail | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    apiFetch<InvoiceDetail>(`/api/invoices/${id}`)
      .then((r) => alive && setD(r))
      .catch((e) => toast.error("Không tải được hóa đơn", errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [id]);

  async function reprint() {
    if (!d) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ printer: string }>(`/api/orders/${d.order.id}/receipt`, {
        method: "POST",
      });
      toast.success(`Đã gửi lệnh in lại ${d.order.code}`, r.printer);
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!id)
    return (
      <Card className="min-w-0 flex-[1_1_340px] self-start">
        <Empty title="Chọn một hóa đơn">Bấm vào một dòng để xem món, khoản thu và in lại.</Empty>
      </Card>
    );
  if (!d || d.order.id !== id)
    return (
      <Card className="min-w-0 flex-[1_1_340px] self-start">
        <Empty title="Đang tải…" />
      </Card>
    );

  const o = d.order;
  const t = o.totals;
  const status = o.status as InvoiceStatus | "OPEN";
  const itemDiscount = o.items.reduce((s, i) => s + (i.status === "CANCELLED" ? 0 : i.discount), 0);
  const label = o.tables.length
    ? o.tables.map((x) => x.name).join(" + ")
    : o.type === "TAKEAWAY"
      ? `Mang về${o.queueNumber ? ` #${o.queueNumber}` : ""}`
      : (ORDER_TYPE_LABEL[o.type] ?? "");
  const cashier = o.payments.at(-1)?.by ?? null;

  return (
    <Card className="sticky top-4 flex min-w-0 flex-[1_1_340px] flex-col gap-3.5 self-start p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[21px] font-bold">{o.code}</h2>
            {status !== "OPEN" ? (
              <Badge tone={STATUS_TONE[status]}>{INVOICE_STATUS_LABEL[status]}</Badge>
            ) : (
              <Badge tone="amber">Đang mở</Badge>
            )}
          </div>
          <p className="num mt-0.5 text-[13px] text-subtle">
            {[
              label,
              o.type === "DINE_IN" ? `${o.guestCount} khách` : null,
              `mở ${formatTime(o.openedAt)}`,
              o.completedAt ? `trả ${formatTime(o.completedAt)}` : null,
              cashier ? `thu ngân ${cashier}` : null,
              d.shift,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <button
          type="button"
          aria-label="Đóng chi tiết"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-sunk text-muted hover:bg-sunk-2"
        >
          <X size={15} />
        </button>
      </div>

      {d.cancel ? (
        <Notice tone="red">
          Đã hủy{d.cancel.at ? ` lúc ${formatTime(d.cancel.at)}` : ""}
          {d.cancel.by ? ` · ${d.cancel.by}` : ""} · lý do: <b>{d.cancel.reason ?? "không ghi"}</b>
        </Notice>
      ) : null}
      {o.mergedInto ? (
        <Notice tone="blue">
          Đơn này đã ghép vào <b>{o.mergedInto.code}</b>. Món và tiền nằm ở đơn đó.
        </Notice>
      ) : null}

      <div className="num flex flex-col text-sm">
        {o.items.map((i) => {
          const cancelled = i.status === "CANCELLED";
          const qty = toMilli(i.quantity) - toMilli(i.returnedQty);
          return (
            <div key={i.id} className="flex gap-2.5 border-b border-line-soft py-2 last:border-0">
              <span className="w-10 shrink-0 text-subtle">
                {i.byWeight ? `${formatQty(qty)}${i.unit}` : formatQty(qty)}
              </span>
              <span className={cn("min-w-0 flex-1", cancelled && "text-subtle line-through")}>
                {i.name}
                {i.modifiers.length ? (
                  <span className="block text-xs text-subtle no-underline">
                    + {i.modifiers.map((m) => m.name).join(", ")}
                  </span>
                ) : null}
                {i.children.length ? (
                  <span className="block text-xs text-subtle">
                    {i.children.map((c) => c.name).join(", ")}
                  </span>
                ) : null}
                {cancelled ? (
                  <span className="block text-xs text-danger-700 no-underline">
                    Hủy: {i.cancelReason ?? "không ghi lý do"}
                  </span>
                ) : i.discount ? (
                  <span className="block text-xs text-subtle">
                    Giảm {formatMoney(i.discount)}
                    {i.discountReason ? ` · ${i.discountReason}` : ""}
                  </span>
                ) : null}
              </span>
              <span className={cn(cancelled && "text-subtle line-through")}>
                {formatMoney(cancelled ? 0 : i.amount + i.discount)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="num flex flex-col gap-1.5 border-t border-dashed border-line-2 pt-2.5 text-sm text-ink-2">
        <Line label="Tiền hàng" value={formatMoney(t.itemsTotal + itemDiscount)} />
        {itemDiscount ? (
          <Line label="Giảm giá món" value={`−${formatMoney(itemDiscount)}`} />
        ) : null}
        {t.orderDiscount ? (
          <Line
            label={`Giảm giá cả đơn${o.discount?.reason ? ` · ${o.discount.reason}` : ""}`}
            value={`−${formatMoney(t.orderDiscount)}`}
          />
        ) : null}
        {t.surcharges.map((s, i) => (
          <Line key={`${s.name}-${i}`} label={s.name} value={`+${formatMoney(s.amount)}`} />
        ))}
        {t.taxAdded ? <Line label="Thuế GTGT" value={`+${formatMoney(t.taxAdded)}`} /> : null}
        {t.rounding ? (
          <Line
            label="Làm tròn"
            value={`${t.rounding > 0 ? "+" : "−"}${formatMoney(Math.abs(t.rounding))}`}
          />
        ) : null}
        <div className="flex items-baseline justify-between text-ink">
          <b>Tổng</b>
          <b className="text-[22px]">{formatMoney(d.savedTotal)}đ</b>
        </div>
        {t.taxTotal && !t.taxAdded ? (
          <Line label="Trong đó thuế GTGT" value={formatMoney(t.taxTotal)} />
        ) : null}
        {o.payments.map((p) => (
          <Line
            key={p.id}
            label={`${p.label} · ${formatTime(p.at)}${p.by ? ` · ${p.by}` : ""}`}
            value={formatMoney(p.amount)}
          />
        ))}
        {o.payments
          .filter((p) => p.change)
          .map((p) => (
            <Line
              key={`c-${p.id}`}
              label={`Khách đưa ${formatMoney(p.received ?? 0)}, trả lại`}
              value={formatMoney(p.change ?? 0)}
            />
          ))}
      </div>

      {o.invoice ? (
        <Notice tone={o.invoice.status === "ISSUED" ? "green" : "gold"}>
          Hóa đơn điện tử:{" "}
          {o.invoice.status === "PENDING"
            ? "đã tạo, chờ gửi sang nhà cung cấp (làm ở GĐ2)."
            : o.invoice.status === "ISSUED"
              ? "đã phát hành."
              : o.invoice.status.toLowerCase()}
          {o.invoice.company ? (
            <>
              {" "}
              Xuất cho <b>{o.invoice.company}</b> · MST {o.invoice.taxCode}.
            </>
          ) : null}
        </Notice>
      ) : null}

      {status === "COMPLETED" && canReprint ? (
        <Button variant="primary" size="lg" loading={busy} onClick={() => void reprint()}>
          <Printer size={16} /> In lại hóa đơn
        </Button>
      ) : null}
      <p className="text-xs leading-relaxed text-subtle">
        Hóa đơn đã thu đủ không sửa được. Hoàn tiền, hủy hóa đơn đã trả cần quyền quản lý, làm ở
        Giai đoạn 2 cùng hóa đơn điện tử.
      </p>
    </Card>
  );
}

function Line({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="min-w-0">{label}</span>
      <span>{value}</span>
    </div>
  );
}
