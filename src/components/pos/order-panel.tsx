"use client";
import { ServiceControls } from "@/components/extensions/controls";

import { useMemo, useState } from "react";
import { CustomerDialog } from "./payment-dialogs";
import {
  ArrowRightLeft,
  BadgePercent,
  Info,
  Minus,
  MoreHorizontal,
  Pencil,
  Plus,
  Scale,
  Send,
  Split,
  Star,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { useNow } from "@/lib/client/clock";
import { formatDuration, formatMoney, formatQty } from "@/lib/format";
import { cn } from "@/lib/cn";
import { adjustmentText } from "@/modules/orders/adjustment-text";
import { P } from "@/modules/auth/permissions";
import { TaxBlock } from "./tax-block";
import { needsOptions, useOrderTitle, usePos } from "./pos-app";
import { usePosPrefs } from "./prefs";
import type { OrderLine } from "./types";

export const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  PENDING_CONFIRM: { text: "Chờ xác nhận", cls: "bg-qr-50 text-qr-700" },
  DRAFT: { text: "Chưa gửi", cls: "bg-warn-100 text-warn-900" },
  SENT: { text: "Đã gửi bếp", cls: "bg-info-50 text-info-700" },
  PREPARING: { text: "Đang làm", cls: "bg-warn-100 text-warn-900" },
  READY: { text: "Xong · chờ mang ra", cls: "bg-brand-100 text-brand-700" },
  SERVED: { text: "Đã ra món", cls: "bg-sunk-2 text-muted" },
  CANCELLED: { text: "Đã hủy", cls: "bg-danger-50 text-danger-700" },
};

/** Trạng thái món theo bếp (2.3.3): "Đang làm · xong 1/2", "Xong · đã ra 1/3". */
export function lineStatus(
  line: Pick<OrderLine, "status" | "quantity" | "readyQty" | "servedQty" | "byWeight">,
) {
  const st = STATUS_LABEL[line.status] ?? STATUS_LABEL.SENT;
  const part = (n: number) => `${qtyOf(n)}/${qtyOf(line.quantity)}`;
  if (line.byWeight) return st;
  if ((line.status === "PREPARING" || line.status === "SENT") && line.readyQty > 0)
    return { text: `Đang làm · xong ${part(line.readyQty)}`, cls: st.cls };
  if (line.status === "READY" && line.servedQty > 0)
    return { text: `Xong · đã ra ${part(line.servedQty)}`, cls: st.cls };
  return st;
}

export function modifierText(line: Pick<OrderLine, "modifiers">) {
  return line.modifiers
    .map((m) => (m.quantity > 1 ? `${m.name} x${m.quantity}` : m.name))
    .join(", ");
}

const qtyOf = (n: number) => formatQty(Math.round(n * 1000));

// Vùng đơn hiện tại (1A.5.9, 1A.5.11, 1A.5.13): món chưa gửi sửa được ngay, món đã gửi qua nút Thao tác.
export function OrderPanel() {
  const {
    order,
    blockers,
    conflict,
    clearConflict,
    setDialog,
    sendKitchen,
    openPayment,
    printProvisional,
    can,
    selectedLineId,
    setSelectedLineId,
    catalog,
    patchItem,
    floor,
    priceInfo,
  } = usePos();
  const [prefs] = usePosPrefs();
  const [customerDialog, setCustomerDialog] = useState(false);
  const title = useOrderTitle();
  const now = useNow();

  const groups = useMemo(() => {
    const items = order?.items ?? [];
    return {
      drafts: items.filter((i) => i.status === "DRAFT"),
      sent: items.filter((i) => !["DRAFT", "CANCELLED", "PENDING_CONFIRM"].includes(i.status)),
      cancelled: items.filter((i) => i.status === "CANCELLED"),
    };
  }, [order]);

  if (!order) {
    return (
      <aside className="flex w-[340px] shrink-0 flex-col items-center justify-center gap-3 border-l border-line bg-white px-8 text-center lg:w-[390px] xl:w-[420px]">
        <div className="text-lg font-bold">Chưa chọn đơn</div>
        <p className="text-sm text-subtle">
          Chạm một bàn ở Phòng bàn để mở bàn hoặc xem đơn. Khách mua mang về thì bấm Bán mang về
          (F2){catalog.apps.length ? ", đơn từ app giao đồ ăn thì bấm Đơn từ app (F8)" : ""}.
        </p>
        {floor.orders.length ? (
          <p className="text-xs text-faint">
            Đang có {floor.orders.length} đơn mở, xem ở nút danh sách đơn trên thanh trên cùng.
          </p>
        ) : null}
      </aside>
    );
  }

  const minutes = now ? (now.getTime() - new Date(order.openedAt).getTime()) / 60_000 : 0;
  const selected = groups.drafts.find((l) => l.id === selectedLineId) ?? null;
  const selectedProduct = selected
    ? catalog.products.find((p) => p.id === selected.productId)
    : undefined;
  const quickNotes = selectedProduct
    ? catalog.noteGroups
        .filter((g) => selectedProduct.noteGroupIds.includes(g.id))
        .flatMap((g) => g.notes)
    : [];
  const notesOf = (l: OrderLine) => (l.note ? l.note.split(/,\s*/).filter(Boolean) : []);
  const toggleNote = (l: OrderLine, text: string) => {
    const cur = notesOf(l);
    const next = cur.includes(text) ? cur.filter((x) => x !== text) : [...cur, text];
    void patchItem(l, { note: next.join(", ") || null });
  };
  const t = order.totals;
  const area = order.tables[0]?.area;
  const canPay =
    can(P.PAYMENT) && !blockers.length && order.items.some((i) => i.status !== "CANCELLED");

  return (
    <aside
      className="flex w-[340px] shrink-0 flex-col border-l border-line bg-white lg:w-[390px] xl:w-[420px]"
      data-testid="vung-don"
    >
      <div className="border-b border-line-soft px-4 pt-4 pb-3 lg:px-5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {/* Mã đơn app phải đọc được đủ để đối chiếu với app, nên xuống dòng chứ không cắt */}
              <h2
                className={cn(
                  "max-w-full text-[24px] leading-tight font-bold",
                  order.appOrderCode ? "break-words" : "truncate",
                )}
              >
                {title}
              </h2>
              <span className="shrink-0 rounded-[7px] bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">
                {order.appOrderCode ? "Đơn app" : order.type === "DINE_IN" ? "Tại bàn" : "Mang về"}
              </span>
              {/* Quán chưa khai báo bảng giá nào thì không hiện (2.6.4) */}
              {priceInfo?.lists.length ? (
                <button
                  type="button"
                  className="flex h-7 max-w-[120px] items-center xl:max-w-[150px] gap-1 rounded-[7px] border border-line-2 px-2 text-xs font-semibold text-brand-700 hover:bg-sunk"
                  onClick={() => setDialog({ kind: "price-list" })}
                  title="Đổi bảng giá cho đơn"
                  data-testid="nut-bang-gia"
                >
                  <Tag size={13} className="shrink-0" />
                  <span className="truncate">{priceInfo.current?.name ?? "Giá niêm yết"}</span>
                </button>
              ) : null}
            </div>
            <div className="mt-1 text-[13px] text-subtle">
              {[
                order.type === "DINE_IN" ? `${order.guestCount} khách` : null,
                `vào ${new Date(order.openedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · ${formatDuration(minutes)}`,
                area,
                order.staff ? `NV: ${order.staff}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
          <span className="shrink-0 text-xs text-subtle">{order.code}</span>
        </div>
        {order.customer && (
          <p className="mt-1 text-sm text-ink-2">
            <strong>{order.customer.name}</strong> · {order.customer.tier ?? "Thành viên"} ·{" "}
            {formatMoney(order.customer.points)} điểm
            {order.customer.note && (
              <span className="block truncate text-gold-900" title={order.customer.note}>
                {order.customer.note}
              </span>
            )}
          </p>
        )}
        {customerDialog && <CustomerDialog onClose={() => setCustomerDialog(false)} />}
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
          {can(P.ORDER) && !order.reservationId && !t.paidTotal && !order.appOrderCode && (
            <button
              type="button"
              className="text-brand-700 hover:underline"
              onClick={() => setCustomerDialog(true)}
            >
              {order.customer ? "Đổi khách" : "Chọn khách"}
            </button>
          )}
          <button
            type="button"
            className="text-brand-700 hover:underline"
            onClick={() => setDialog({ kind: "history" })}
          >
            Lịch sử gửi bếp
          </button>
          <button
            type="button"
            className="text-brand-700 hover:underline disabled:text-ghost disabled:no-underline"
            onClick={() => void printProvisional()}
            disabled={!!blockers.length || order.items.length === 0}
            title={blockers.length ? blockers.join(", ") : undefined}
            data-testid="nut-tam-tinh"
          >
            In tạm tính{order.provisionalCount ? ` (${order.provisionalCount})` : ""}
          </button>
          {order.appOrderCode && !t.paidTotal ? (
            <button
              type="button"
              className="text-brand-700 hover:underline"
              onClick={() => setDialog({ kind: "app-order", edit: true })}
              data-testid="nut-sua-don-app"
            >
              Sửa app, mã đơn
            </button>
          ) : null}
          <button
            type="button"
            className="text-danger-700 hover:underline"
            onClick={() => setDialog({ kind: "cancel-order" })}
          >
            Hủy đơn
          </button>
        </div>
        {priceInfo?.needsChoice ? (
          <button
            type="button"
            onClick={() => setDialog({ kind: "price-list" })}
            className="mt-2.5 flex w-full items-center justify-between gap-3 rounded-[11px] bg-warn-100 px-3 py-2 text-left text-[13px] text-warn-900"
            data-testid="nhac-chon-bang-gia"
          >
            <span>
              {priceInfo.lists.filter((l) => !l.mismatch).length} bảng giá cùng khớp, đang tính giá
              niêm yết
            </span>
            <b className="shrink-0 underline">Chọn bảng giá</b>
          </button>
        ) : null}
      </div>

      {conflict ? (
        <div className="mx-4 mt-3 flex gap-2 rounded-[12px] border border-info-700/30 bg-info-50 px-3 py-2.5 text-[13px] text-info-700">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">{conflict}</span>
          <button type="button" aria-label="Đóng" onClick={clearConflict}>
            <X size={15} />
          </button>
        </div>
      ) : null}

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3 lg:px-5">
        {order.items.length === 0 ? (
          <div className="py-10 text-center text-sm text-subtle">
            Đơn chưa có món. Chọn món ở Thực đơn
            {order.note ? (
              <div className="mt-2 text-gold-900">Ghi chú đơn: {order.note}</div>
            ) : null}
          </div>
        ) : null}

        {order.items
          .filter((l) => l.status !== "CANCELLED" && (l.timer || l.buffet))
          .map((l) => (
            <ServiceControls key={l.id} line={l} />
          ))}
        {groups.drafts.length ? (
          <div className="mb-3">
            <div className="mb-2 text-[11px] font-bold tracking-wide text-warn-900 uppercase">
              Chưa gửi bếp · {groups.drafts.length}
            </div>
            <div className="flex flex-col gap-2">
              {groups.drafts.map((l) => (
                <DraftLine
                  key={l.id}
                  line={l}
                  selected={l.id === selectedLineId}
                  onSelect={() => setSelectedLineId(l.id)}
                  showParts={prefs.showComboParts}
                />
              ))}
            </div>
          </div>
        ) : null}

        {groups.sent.length ? (
          <div className="mb-3">
            <div className="mb-1 text-[11px] font-bold tracking-wide text-subtle uppercase">
              Đã gửi bếp
            </div>
            {groups.sent.map((l) => (
              <SentLine key={l.id} line={l} showParts={prefs.showComboParts} />
            ))}
          </div>
        ) : null}

        {groups.cancelled.length ? (
          <details className="mb-2 text-[13px] text-subtle">
            <summary className="cursor-pointer py-1 font-semibold">
              Đã hủy · {groups.cancelled.length}
            </summary>
            {groups.cancelled.map((l) => (
              <div key={l.id} className="flex justify-between gap-2 py-1">
                <span className="line-through">
                  {qtyOf(l.quantity)} × {l.name}
                </span>
                <span className="text-right text-xs">{l.cancelReason}</span>
              </div>
            ))}
          </details>
        ) : null}
      </div>

      {selected ? (
        <div className="border-t border-line-soft px-4 pt-2.5 pb-3 lg:px-5">
          <div className="mb-2 text-[13px] text-subtle">
            Ghi chú nhanh cho <b className="text-ink">{selected.name}</b>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {quickNotes.map((n) => {
              const on = notesOf(selected).includes(n);
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleNote(selected, n)}
                  className={cn(
                    "h-9 rounded-full border px-3 text-[13px] font-semibold",
                    on
                      ? "border-brand-700 bg-brand-700 text-white"
                      : "border-line-2 bg-white hover:bg-sunk",
                  )}
                >
                  {n}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={selected.takeaway}
              onClick={() => void patchItem(selected, { takeaway: !selected.takeaway })}
              className={cn(
                "h-9 rounded-full border px-3 text-[13px] font-semibold",
                selected.takeaway
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-line-2 bg-white hover:bg-sunk",
              )}
            >
              Mang về
            </button>
            <button
              type="button"
              aria-pressed={selected.priority}
              onClick={() => void patchItem(selected, { priority: !selected.priority })}
              className={cn(
                "h-9 rounded-full border px-3 text-[13px] font-semibold",
                selected.priority
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-line-2 bg-white hover:bg-sunk",
              )}
            >
              Làm trước
            </button>
            <button
              type="button"
              aria-pressed={!!selected.discount}
              onClick={() => setDialog({ kind: "item-discount", line: selected })}
              className={cn(
                "h-9 rounded-full border px-3 text-[13px] font-semibold",
                selected.discount
                  ? "border-danger-600 bg-danger-50 text-danger-700"
                  : "border-line-2 bg-white hover:bg-sunk",
              )}
              data-testid="nut-giam-gia-mon"
            >
              Giảm giá
            </button>
          </div>
        </div>
      ) : null}

      <div className="border-t border-line-soft px-4 pt-3 pb-4 lg:px-5">
        <dl className="flex flex-col gap-1 text-sm text-ink-2">
          <Row label="Tiền hàng" value={formatMoney(t.itemsTotal)} />
          {t.orderDiscount ? (
            <Row
              label={
                order.benefits?.total
                  ? "Giảm giá và ưu đãi"
                  : `Giảm giá đơn${
                      order.discount?.type === "PERCENT"
                        ? ` ${adjustmentText("PERCENT", order.discount.value)}`
                        : ""
                    }${order.discount?.reason ? ` · ${order.discount.reason}` : ""}`
              }
              value={`−${formatMoney(t.orderDiscount)}`}
              tone="danger"
            />
          ) : null}
          {t.surcharges.map((s) =>
            s.amount ? (
              <Row key={s.name} label={s.name} value={`+${formatMoney(s.amount)}`} />
            ) : null,
          )}
          {t.taxAdded ? (
            <Row label="Thuế GTGT cộng thêm" value={`+${formatMoney(t.taxAdded)}`} />
          ) : null}
          {t.rounding ? (
            <Row
              label="Làm tròn"
              value={`${t.rounding > 0 ? "+" : "−"}${formatMoney(Math.abs(t.rounding))}`}
            />
          ) : null}
        </dl>
        <div className="mt-2 flex items-end justify-between">
          <span className="text-[15px] font-semibold">
            Tổng thanh toán
            {order.appOrderCode ? (
              <span className="block text-xs font-normal text-subtle">
                phải bằng tiền món trên app
              </span>
            ) : null}
          </span>
          <span
            className="num text-[28px] leading-none font-bold text-brand-700"
            data-testid="tong-tien"
          >
            {formatMoney(t.total)}đ
          </span>
        </div>
        <TaxBlock totals={t} />
        {t.paidTotal ? (
          <div className="mt-2 flex justify-between rounded-[10px] bg-gold-50 px-3 py-1.5 text-sm font-semibold text-gold-900">
            <span>
              Đã thu {formatMoney(t.paidTotal)}
              {order.payments.length > 1 ? ` · ${order.payments.length} lần` : ""}
            </span>
            <span className="num">Còn {formatMoney(Math.max(0, t.total - t.paidTotal))}đ</span>
          </div>
        ) : null}
        {/* Đơn từ app là một đơn riêng: không chuyển, ghép, tách (2.7.1) */}
        <div className={cn("mt-3 grid gap-2", !order.appOrderCode && "grid-cols-3")}>
          {order.appOrderCode ? null : (
            <>
              <button
                type="button"
                onClick={() => setDialog({ kind: "table-ops", tab: "move" })}
                className="flex h-12 items-center justify-center gap-1.5 rounded-[13px] border border-line-2 bg-white text-[14px] font-semibold whitespace-nowrap hover:bg-sunk"
                data-testid="nut-chuyen-ghep"
              >
                <ArrowRightLeft size={16} /> Chuyển · Ghép
              </button>
              <button
                type="button"
                onClick={() => setDialog({ kind: "table-ops", tab: "split" })}
                className="flex h-12 items-center justify-center gap-1.5 rounded-[13px] border border-line-2 bg-white text-[14px] font-semibold whitespace-nowrap hover:bg-sunk"
                data-testid="nut-tach"
              >
                <Split size={16} /> Tách
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setDialog({ kind: "discount" })}
            className={cn(
              "flex h-12 items-center justify-center gap-1.5 rounded-[13px] border text-[14px] font-semibold whitespace-nowrap",
              order.discount || order.surcharges.some((x) => x.active)
                ? "border-danger-600 bg-danger-50 text-danger-700"
                : "border-line-2 bg-white hover:bg-sunk",
            )}
            data-testid="nut-giam-gia"
          >
            <BadgePercent size={16} /> Giảm giá
          </button>
        </div>
        <div className="mt-2.5 grid grid-cols-[1fr_1.4fr] gap-2.5">
          <button
            type="button"
            onClick={() => void sendKitchen()}
            disabled={order.counts.draft === 0}
            className="flex h-14 items-center justify-center gap-2 rounded-[14px] border-2 border-gold-500 bg-gold-50 text-[17px] font-bold text-gold-900 hover:bg-[#f5ecd9] disabled:border-line disabled:bg-sunk disabled:text-ghost"
          >
            <Send size={18} /> Gửi bếp
            {order.counts.draft ? (
              <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-gold-600 px-1.5 text-sm text-white">
                {order.counts.draft}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={openPayment}
            disabled={!canPay}
            title={blockers.length ? blockers.join(", ") : undefined}
            className="flex h-14 flex-col items-center justify-center rounded-[14px] bg-brand-700 text-[17px] leading-tight font-bold text-white hover:bg-brand-800 disabled:bg-sunk-2 disabled:text-faint"
            data-testid="nut-thanh-toan"
          >
            Thanh toán
            <span className="text-[11px] font-semibold opacity-80">
              {blockers.length
                ? "Còn món chờ cân"
                : !can(P.PAYMENT)
                  ? "Không có quyền thu tiền"
                  : t.paidTotal
                    ? `Còn ${formatMoney(Math.max(0, t.total - t.paidTotal))} · F9`
                    : "F9"}
            </span>
          </button>
        </div>
      </div>
    </aside>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "danger" }) {
  return (
    <div className={cn("flex justify-between gap-3", tone === "danger" && "text-danger-700")}>
      <dt className="min-w-0 truncate">{label}</dt>
      <dd className="num shrink-0">{value}</dd>
    </div>
  );
}

function Flags({ line }: { line: OrderLine }) {
  const { priceInfo } = usePos();
  // Món gọi theo bảng giá khác bảng đang áp (ví dụ gọi trong giờ vàng, nay hết giờ): ghi tên bảng
  const otherList =
    line.priceList && line.originalPrice == null && line.priceList.id !== priceInfo?.current?.id
      ? line.priceList.name
      : null;
  const priced = !!line.discount || line.originalPrice != null || !!otherList;
  if (!line.priority && !line.takeaway && !line.note && !line.modifiers.length && !priced)
    return null;
  return (
    <div className="mt-0.5 flex flex-col gap-0.5 text-xs">
      {otherList ? (
        <span className="flex items-center gap-1 text-subtle">
          <Tag size={11} /> Giá {otherList}
        </span>
      ) : null}
      {line.originalPrice != null ? (
        <span className="num font-semibold text-gold-900">
          Sửa giá từ {formatMoney(line.originalPrice)}
          {line.priceReason ? ` · ${line.priceReason}` : ""}
        </span>
      ) : null}
      {line.discount ? (
        <span className="num font-semibold text-danger-700" data-testid="giam-gia-dong">
          Giảm{" "}
          {line.discountRate != null
            ? `${adjustmentText("PERCENT", line.discountRate)} (−${formatMoney(line.discount)})`
            : `${formatMoney(line.discount)}`}
          {line.discountReason ? ` · ${line.discountReason}` : ""}
        </span>
      ) : null}
      {line.modifiers.length ? <span className="text-subtle">+ {modifierText(line)}</span> : null}
      {line.note ? <span className="font-semibold text-gold-900">* {line.note}</span> : null}
      {line.priority || line.takeaway ? (
        <span className="flex gap-1.5">
          {line.priority ? (
            <span className="flex items-center gap-0.5 font-semibold text-gold-600">
              <Star size={11} fill="currentColor" /> Ưu tiên
            </span>
          ) : null}
          {line.takeaway ? <span className="font-semibold text-info-700">Mang về</span> : null}
        </span>
      ) : null}
    </div>
  );
}

function ComboParts({ line }: { line: OrderLine }) {
  if (!line.children.length) return null;
  return (
    <ul className="mt-1 flex flex-col gap-0.5 text-xs text-subtle">
      {line.children.map((c) => (
        <li key={c.id}>
          · {qtyOf(c.quantity)} × {c.name}
        </li>
      ))}
    </ul>
  );
}

function DraftLine({
  line,
  selected,
  onSelect,
  showParts,
}: {
  line: OrderLine;
  selected: boolean;
  onSelect: () => void;
  showParts: boolean;
}) {
  const { patchItem, removeItem, setDialog, catalog } = usePos();
  const product = catalog.products.find((p) => p.id === line.productId);
  const step = (d: number) => {
    const next = line.quantity + d;
    if (next <= 0) void removeItem(line);
    else void patchItem(line, { quantity: next });
  };
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === "Enter" && onSelect()}
      data-testid="dong-nhap"
      className={cn(
        "rounded-[14px] border px-3 py-2.5 transition-colors",
        line.pendingWeight
          ? "border-danger-100 bg-danger-50/50"
          : selected
            ? "border-brand-700 bg-brand-50"
            : "border-line hover:border-line-strong",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">
            {line.name}
            {line.byWeight ? (
              <span className="num text-xs font-normal text-subtle">
                {" "}
                · {formatMoney(line.unitPrice + line.modifierTotal)}/{line.unit}
              </span>
            ) : null}
          </div>
          <Flags line={line} />
          {showParts ? <ComboParts line={line} /> : null}
        </div>
        <div className="num shrink-0 font-semibold">
          {line.pendingWeight ? "≈ " : ""}
          {formatMoney(line.amount)}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {line.byWeight ? (
          <>
            <button
              type="button"
              onClick={() => setDialog({ kind: "qty", line, weight: true })}
              title="Sửa số ước tính"
              className="num h-9 shrink-0 rounded-[10px] border border-line-2 bg-white px-3 text-sm font-semibold whitespace-nowrap"
            >
              {qtyOf(line.quantity)} {line.unit}
            </button>
            {line.pendingWeight ? (
              <span className="shrink-0 rounded-[7px] bg-danger-50 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-danger-700">
                Chờ cân
              </span>
            ) : (
              <span className="shrink-0 rounded-[7px] bg-brand-100 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-brand-700">
                Đã cân
              </span>
            )}
            <button
              type="button"
              onClick={() => setDialog({ kind: "weight", line })}
              className="flex h-9 shrink-0 items-center gap-1 rounded-[10px] border border-danger-600 bg-white px-2.5 text-[13px] font-semibold whitespace-nowrap text-danger-700"
            >
              <Scale size={14} /> Nhập cân
            </button>
          </>
        ) : (
          <div className="flex items-center rounded-[11px] border border-line-2 bg-white">
            <button
              type="button"
              aria-label="Bớt một"
              onClick={() => step(-1)}
              className="flex h-9 w-9 items-center justify-center"
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              onClick={() => setDialog({ kind: "qty", line, weight: false })}
              className="num h-9 min-w-9 px-1 text-[15px] font-bold"
              aria-label="Nhập số lượng"
            >
              {qtyOf(line.quantity)}
            </button>
            <button
              type="button"
              aria-label="Thêm một"
              onClick={() => step(1)}
              className="flex h-9 w-9 items-center justify-center"
            >
              <Plus size={15} />
            </button>
          </div>
        )}
        {line.byWeight ? null : (
          <span className="num truncate text-xs text-subtle">
            {formatMoney(line.unitPrice + line.modifierTotal)}
          </span>
        )}
        <span className="ml-auto flex gap-1">
          {product &&
          (needsOptions(product) || product.noteGroupIds.length) &&
          product.kind !== "COMBO" ? (
            <button
              type="button"
              aria-label="Sửa lựa chọn, ghi chú"
              onClick={() => setDialog({ kind: "options", product, edit: line })}
              className="flex h-9 w-9 items-center justify-center rounded-[10px] text-subtle hover:bg-sunk"
            >
              <Pencil size={15} />
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Xóa món"
            onClick={() => void removeItem(line)}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] text-danger-700 hover:bg-danger-50"
          >
            <Trash2 size={15} />
          </button>
        </span>
      </div>
    </div>
  );
}

function SentLine({ line, showParts }: { line: OrderLine; showParts: boolean }) {
  const { setDialog } = usePos();
  const st = lineStatus(line);
  return (
    <div
      className={cn(
        "flex gap-3 border-b border-line-soft py-2.5 last:border-0",
        line.pendingWeight && "-mx-2 rounded-[12px] border-danger-100 bg-danger-50/60 px-2",
      )}
    >
      <span className="num flex h-9 min-w-9 shrink-0 items-center justify-center rounded-[10px] bg-sunk px-1.5 text-sm font-bold">
        {qtyOf(line.quantity - line.returnedQty)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">
          {line.name}
          {line.byWeight ? <span className="font-normal text-subtle"> · {line.unit}</span> : null}
        </div>
        <Flags line={line} />
        {showParts ? <ComboParts line={line} /> : null}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {line.pendingWeight ? (
            <span className="rounded-[7px] bg-danger-50 px-2 py-0.5 text-xs font-semibold text-danger-700">
              Chờ cân
            </span>
          ) : (
            <span className={cn("rounded-[7px] px-2 py-0.5 text-xs font-semibold", st.cls)}>
              {st.text}
            </span>
          )}
          {line.returnedQty ? (
            <span className="rounded-[7px] bg-sunk-2 px-2 py-0.5 text-xs font-semibold text-muted">
              trả lại {qtyOf(line.returnedQty)}
            </span>
          ) : null}
          <span className="num text-xs text-subtle">
            {formatMoney(line.unitPrice + line.modifierTotal)}{" "}
            {line.byWeight ? `/ ${line.unit}` : `× ${qtyOf(line.quantity - line.returnedQty)}`}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="num font-semibold">
          {line.pendingWeight ? "≈ " : ""}
          {formatMoney(line.amount)}
        </span>
        {line.pendingWeight ? (
          <button
            type="button"
            onClick={() => setDialog({ kind: "weight", line })}
            className="flex h-8 items-center gap-1 rounded-[9px] border border-danger-600 px-2 text-xs font-semibold text-danger-700"
          >
            <Scale size={13} /> Nhập cân
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setDialog({ kind: "actions", line })}
            className="flex h-8 items-center gap-1 rounded-[9px] border border-line-2 px-2 text-xs font-semibold hover:bg-sunk"
            aria-label={`Thao tác ${line.name}`}
          >
            Thao tác <MoreHorizontal size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
