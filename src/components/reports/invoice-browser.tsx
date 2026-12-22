"use client";

import { DateInput } from "@/components/admin/date-input";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Printer, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, Empty, Notice } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { printed } from "@/lib/client/print-slip";
import type { PrintOutcome } from "@/modules/printing/document";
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
import { RefundDialog } from "@/components/refunds/refund-dialog";
import { EINVOICE_STATE_TONE } from "@/modules/refunds/shared";
import { appOrderName } from "@/modules/orders/label";

// Danh sách hóa đơn (1B.5.1, KE-HOACH 5.8): lọc, xem chi tiết, in lại, xuất Excel; hoàn tiền (2.2).

type Preset = "today" | "yesterday" | "7d" | "custom";

const STATUS_TONE: Record<InvoiceStatus, Tone> = {
  COMPLETED: "green",
  CANCELLED: "red",
  MERGED: "blue",
};

export interface InvoiceBrowserProps {
  own: boolean;
  canReprint: boolean;
  canRefund: boolean;
  staff: { id: string; name: string }[];
  tables: { id: string; name: string }[];
  /** Mở thẳng một hóa đơn (từ báo cáo): ngày bán hàng lúc đóng, mã, id */
  initial?: { id: string; code: string; day: string } | null;
}

export function InvoiceBrowser({
  own,
  canReprint,
  canRefund,
  staff,
  tables,
  initial,
}: InvoiceBrowserProps) {
  const [today, setToday] = useState<string | null>(null);
  const [preset, setPreset] = useState<Preset>(initial ? "custom" : "today");
  const [range, setRange] = useState<{ from: string; to: string } | null>(
    initial ? { from: initial.day, to: initial.day } : null,
  );
  const [q, setQ] = useState(initial?.code ?? "");
  const [shiftId, setShiftId] = useState("");
  const [tableId, setTableId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const applied = [shiftId, tableId, staffId, method, status].filter(Boolean).length;
  const [data, setData] = useState<InvoiceList | null>(null);
  const [more, setMore] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(initial?.id ?? null);
  const [shifts, setShifts] = useState<{ id: string; name: string; openedBy: string }[]>([]);
  const [tick, setTick] = useState(0);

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
  }, [params, tick]);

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
      "h-10 rounded-lg border px-2 text-xs font-medium whitespace-nowrap sm:px-3 sm:text-[13px]",
      active ? "border-brand-700 bg-brand-700 text-white" : "border-line-2 bg-white hover:bg-sunk",
    );

  return (
    <div className="flex flex-wrap items-start gap-4">
      <Card className="min-w-0 flex-[2_1_620px] overflow-hidden">
        <div className="flex flex-col gap-3 px-3 pt-4 sm:px-5 sm:pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-ctl border border-line-2 px-3 focus-within:border-brand-700 sm:min-w-[188px]">
              <Search size={15} className="text-subtle" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Mã đơn, bàn, khách"
                aria-label="Tìm hóa đơn"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </label>
            <div className="order-last flex w-full flex-wrap gap-1 sm:order-none sm:w-auto [&>button]:grow">
              {" "}
              {(
                [
                  ["today", "Hôm nay"],
                  ["yesterday", "Hôm qua"],
                  ["7d", "7 ngày"],
                  ["custom", "Chọn ngày"],
                ] as const
              ).map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={preset === p}
                  className={chip(preset === p)}
                  onClick={() => pick(p)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="flex h-10 items-center gap-1 rounded-ctl border border-line-2 px-3 text-[13px] font-medium sm:hidden"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal size={16} /> Lọc
              {applied > 0 && <span className="num text-brand-700"> ({applied})</span>}
            </button>
            <a
              aria-label="Xuất Excel"
              title="Xuất Excel"
              href={exportHref}
              className="ml-auto inline-flex h-10 items-center gap-2 rounded-[11px] border border-line-2 bg-white px-3.5 text-sm font-semibold hover:bg-sunk"
            >
              <Download size={16} /> <span className="hidden sm:inline">Xuất Excel</span>
            </a>
          </div>
          {preset === "custom" && range ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-subtle">Ngày bán hàng từ</span>
              <DateInput
                value={range.from}
                max={today ?? undefined}
                onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })}
                className="h-10 w-[160px]"
                aria-label="Từ ngày"
              />
              <span className="text-subtle">đến</span>
              <DateInput
                value={range.to}
                max={today ?? undefined}
                onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })}
                className="h-10 w-[160px]"
                aria-label="Đến ngày"
              />
            </div>
          ) : null}
          <div
            className={cn(
              "flex-wrap gap-2 sm:flex [&>select]:max-w-full [&>select]:grow",
              showFilters ? "flex" : "hidden",
            )}
          >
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
            <div className="num flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-subtle">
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
            <table className="invoice-list w-full text-sm sm:min-w-[660px]">
              <thead>
                <tr className="border-y border-line-soft bg-soft text-left text-xs whitespace-nowrap text-subtle">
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
                        selected === r.id ? "bg-brand-50" : "hover:bg-soft",
                      )}
                    >
                      <td
                        className={cn(
                          "px-5 py-3 font-semibold whitespace-nowrap",
                          !done && "text-subtle",
                        )}
                      >
                        <button
                          type="button"
                          className="rounded text-brand-800 hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(r.id);
                          }}
                        >
                          {r.code}
                        </button>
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
                        {done && r.refunded ? (
                          <span className="block text-xs font-normal text-danger-700">
                            hoàn −{formatMoney(r.refunded)}
                          </span>
                        ) : null}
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
      <InvoicePanel
        id={selected}
        canReprint={canReprint}
        canRefund={canRefund}
        onClose={() => setSelected(null)}
        onChanged={() => setTick((t) => t + 1)}
      />
    </div>
  );
}

const EINVOICE_TEXT: Record<string, string> = {
  PENDING: "chờ gửi sang nhà cung cấp.",
  SENDING: "đang gửi.",
  ISSUED: "đã phát hành.",
  FAILED: "gửi lỗi, xử lý ở trang Hóa đơn điện tử.",
  CANCELLED: "đã hủy.",
  REPLACED: "đã thay thế.",
  ADJUSTED: "đã điều chỉnh.",
};

function InvoicePanel({
  id,
  canReprint,
  canRefund,
  onClose,
  onChanged,
}: {
  id: string | null;
  canReprint: boolean;
  canRefund: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [d, setD] = useState<InvoiceDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    apiFetch<InvoiceDetail>(`/api/invoices/${id}`)
      .then((r) => alive && setD(r))
      .catch((e) => toast.error("Không tải được hóa đơn", errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [id, version]);

  useEffect(() => {
    if (id && d?.order.id === id && window.matchMedia("(max-width: 1279px)").matches) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "nearest" });
    }
  }, [id, d?.order.id]);

  async function reprintRefund(refundId: string, code: string) {
    try {
      const r = await apiFetch<PrintOutcome>(`/api/refunds/${refundId}/print`, {
        method: "POST",
      });
      printed(r, `Đã gửi lệnh in lại ${code}`);
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    }
  }

  async function reprint() {
    if (!d) return;
    setBusy(true);
    try {
      const r = await apiFetch<PrintOutcome>(`/api/orders/${d.order.id}/receipt`, {
        method: "POST",
      });
      printed(r, `Đã gửi lệnh in lại ${d.order.code}`);
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!id)
    return (
      <Card className="hidden min-w-0 flex-[1_1_340px] self-start xl:block">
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
    : o.appOrderCode
      ? appOrderName(o)
      : o.type === "TAKEAWAY"
        ? `Mang về${o.queueNumber ? ` #${o.queueNumber}` : ""}`
        : (ORDER_TYPE_LABEL[o.type] ?? "");
  const cashier = o.payments.at(-1)?.by ?? null;

  return (
    <Card className="flex min-w-0 flex-[1_1_340px] flex-col gap-4 self-start p-4 max-xl:order-first xl:sticky xl:top-4 xl:p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 ref={heading} tabIndex={-1} className="scroll-mt-24 text-xl font-semibold">
              {o.code}
            </h2>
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

      {d.refunds.length ? (
        <div className="flex flex-col gap-2 rounded-[14px] bg-danger-50 px-4 py-3 text-sm">
          <div className="num flex justify-between font-semibold text-danger-700">
            <span>Đã hoàn {d.refunds.length} phiếu</span>
            <span>−{formatMoney(d.refunded)}đ</span>
          </div>
          {d.refunds.map((r) => (
            <div key={r.id} className="border-t border-danger-100 pt-2 first:border-0 first:pt-0">
              <div className="num flex flex-wrap items-center gap-x-2 gap-y-1">
                <b>{r.code}</b>
                <span className="text-subtle">
                  {formatShortDate(r.at)} {formatTime(r.at)} · {r.method} · {r.by}
                  {r.approvedBy ? ` · duyệt ${r.approvedBy}` : ""}
                </span>
                <span className="ml-auto font-semibold">−{formatMoney(r.amount)}</span>
              </div>
              <div className="text-xs text-ink-2">{r.summary}</div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-subtle">Lý do: {r.reason}</span>
                {r.einvoice.state !== "none" ? (
                  <Badge tone={EINVOICE_STATE_TONE[r.einvoice.state]}>{r.einvoice.label}</Badge>
                ) : null}
                {canReprint ? (
                  <button
                    type="button"
                    onClick={() => void reprintRefund(r.id, r.code)}
                    className="ml-auto font-semibold text-brand-700"
                  >
                    In lại phiếu
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {o.invoice ? (
        <Notice
          tone={
            o.invoice.status === "FAILED"
              ? "red"
              : o.invoice.status === "PENDING" || o.invoice.status === "SENDING"
                ? "gold"
                : "green"
          }
        >
          Hóa đơn điện tử: {EINVOICE_TEXT[o.invoice.status] ?? o.invoice.status.toLowerCase()}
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
      {status === "COMPLETED" && canRefund && d.savedTotal - d.refunded > 0 ? (
        <Button variant="danger" size="lg" onClick={() => setRefunding(true)}>
          <RotateCcw size={16} /> Hoàn tiền
        </Button>
      ) : null}
      <p className="text-xs leading-relaxed text-subtle">
        Hóa đơn đã thu đủ không sửa được. Khách trả lại món thì lập phiếu hoàn tiền: cần quyền hoàn
        tiền (thu ngân nhờ quản lý nhập PIN), tiền hoàn ghi vào ca đang mở.
      </p>
      {canRefund && refunding ? (
        <RefundDialog
          orderId={o.id}
          onClose={() => setRefunding(false)}
          onDone={() => {
            setVersion((v) => v + 1);
            onChanged();
          }}
        />
      ) : null}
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
