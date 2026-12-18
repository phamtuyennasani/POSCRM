"use client";

import { useMemo, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Switch } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useApproval } from "@/components/auth/approval";
import { apiFetch } from "@/lib/client/api";
import { formatMoney, formatQty } from "@/lib/format";
import { cn } from "@/lib/cn";
import { mulRatio } from "@/lib/money";
import { lineAmount } from "@/lib/quantity";
import { P } from "@/modules/auth/permissions";
import { adjustmentText } from "@/modules/orders/adjustment-text";
import { priceOrder } from "@/modules/orders/pricing";
import { ReasonPicker } from "./item-actions";
import { useOrderTitle, usePos } from "./pos-app";
import type { OrderLine, OrderView, PosSetup } from "./types";

// Giảm giá cả đơn, thu khác (1B.2.3, 1B.2.4) và giảm giá món, sửa giá (1B.2.2).
// Theo màn "Giảm giá, thu khác" và "Thao tác trên món" của bộ giao diện.

type Kind = "PERCENT" | "AMOUNT";
const ITEM_PRESETS = { PERCENT: [500, 1000, 2000, 5000], AMOUNT: [10000, 20000, 50000, 100000] };
const ORDER_PRESETS = {
  PERCENT: [500, 1000, 1500, 2000],
  AMOUNT: [20000, 50000, 100000, 200000],
};

/** Thu ngân cần PIN không (KE-HOACH 5.6): quyền đầy đủ thì không; "cần PIN" thì so với hạn mức. */
function limitInfo(
  scope: string | undefined,
  kind: "item" | "order",
  type: Kind,
  value: number,
  limits: PosSetup["settings"]["discountLimits"],
) {
  const pct = kind === "item" ? limits.itemPercent : limits.orderPercent;
  const amount = kind === "item" ? limits.itemAmount : limits.orderAmount;
  const limitText =
    pct || amount
      ? [pct ? `${pct}%` : null, amount ? `${formatMoney(amount)}đ` : null]
          .filter(Boolean)
          .join(" hoặc ")
      : null;
  if (!scope) return { allowed: false, needPin: false, text: "Bạn không có quyền giảm giá" };
  if (scope !== "APPROVAL" || value <= 0)
    return { allowed: true, needPin: false, text: "Áp dụng ngay, ghi vào nhật ký" };
  const over = type === "PERCENT" ? value > pct * 100 : value > amount;
  if (!over)
    return {
      allowed: true,
      needPin: false,
      text: `Trong hạn mức của thu ngân (${limitText}) · áp dụng ngay`,
    };
  return {
    allowed: true,
    needPin: true,
    text: limitText
      ? `Vượt hạn mức của thu ngân (${limitText}) · cần PIN quản lý`
      : "Thu ngân giảm giá cần quản lý nhập PIN để duyệt",
  };
}

function ValuePicker({
  type,
  value,
  onType,
  onValue,
  presets,
  max,
}: {
  type: Kind;
  value: number;
  onType: (t: Kind) => void;
  onValue: (v: number) => void;
  presets: Record<Kind, number[]>;
  max?: number;
}) {
  // Ô "mức khác" chỉ hiện số khi mức đang dùng không nằm trong các nút có sẵn
  const [pctText, setPctText] = useState(
    type === "PERCENT" && value && !presets.PERCENT.includes(value) ? String(value / 100) : "",
  );
  const isPreset = presets[type].includes(value) || value === 0;
  return (
    <div className="flex flex-col gap-2.5">
      <Pills<Kind>
        size="lg"
        value={type}
        onChange={(t) => {
          onType(t);
          onValue(0);
          setPctText("");
        }}
        items={[
          { value: "PERCENT", label: "Theo %" },
          { value: "AMOUNT", label: "Số tiền" },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {[0, ...presets[type]].map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            disabled={max !== undefined && type === "AMOUNT" && v > max}
            onClick={() => {
              onValue(v);
              setPctText("");
            }}
            className={cn(
              "num h-12 min-w-[84px] rounded-[12px] border-[1.5px] px-3.5 text-[15px] font-semibold disabled:opacity-40",
              value === v
                ? "border-brand-700 bg-brand-50 text-brand-700"
                : "border-line-2 bg-white hover:bg-sunk",
            )}
          >
            {v === 0 ? "Không giảm" : adjustmentText(type, v)}
          </button>
        ))}
        <div className="w-[150px]">
          {type === "PERCENT" ? (
            <div className="relative">
              <Input
                inputMode="decimal"
                className={cn("num h-12 pr-8 text-right", !isPreset && "border-brand-700")}
                placeholder="Mức khác"
                aria-label="Giảm mức % khác"
                value={pctText.replace(".", ",")}
                onChange={(e) => {
                  const t = e.target.value.replace(",", ".").replace(/[^\d.]/g, "");
                  setPctText(t);
                  const n = Number(t);
                  onValue(Number.isFinite(n) ? Math.min(10000, Math.round(n * 100)) : 0);
                }}
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-subtle">
                %
              </span>
            </div>
          ) : (
            <MoneyInput
              className={cn("h-12", !isPreset && "border-brand-700")}
              placeholder="Số khác"
              aria-label="Giảm số tiền khác"
              value={isPreset ? null : value}
              onChange={(v) => onValue(v ?? 0)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** Đơn nhìn bằng hàm tính tiền với giảm giá, thu khác đang chọn (xem trước khi áp dụng). */
function preview(
  order: OrderView,
  setup: PosSetup,
  discount: { type: Kind; value: number } | null,
  surcharges: { id: string; name: string; type: Kind; value: number; taxRateBp: number | null }[],
) {
  const tax = setup.settings.tax;
  return priceOrder({
    settings: {
      taxMethod: tax.method,
      pricesIncludeTax: tax.pricesIncludeTax,
      roundingStep: order.appOrderCode ? 0 : tax.roundingStep, // đơn app không làm tròn (2.7.1)
      roundingMode: tax.roundingMode,
    },
    lines: order.items.map((i) => ({
      id: i.id,
      unitPrice: i.unitPrice,
      quantity: Math.round(i.quantity * 1000),
      returnedQty: Math.round(i.returnedQty * 1000),
      modifierTotal: i.modifierTotal,
      discount: i.discount,
      taxRateBp: i.taxRateBp,
      counted: i.status !== "CANCELLED" && i.status !== "PENDING_CONFIRM",
    })),
    orderDiscount: discount,
    surcharges,
  });
}

export function OrderDiscountDialog({ onClose }: { onClose: () => void }) {
  const { order, setup, me, mutate } = usePos();
  const title = useOrderTitle();
  const withApproval = useApproval();
  const current = order?.discount ?? null;
  const [type, setType] = useState<Kind>(current?.type ?? "PERCENT");
  const [value, setValue] = useState(current?.value ?? 0);
  const [reason, setReason] = useState(current?.reason ?? "");
  // Khoản thu khác: khoản quán đang dùng, cộng khoản đã chụp vào đơn mà quán đã ngừng
  const rows = useMemo(() => {
    if (!order) return [];
    const list = setup.surcharges.map((d) => {
      const r = order.surcharges.find((s) => s.surchargeId === d.id);
      return {
        id: d.id,
        name: r?.name ?? d.name,
        type: (r?.type ?? d.type) as Kind,
        value: r?.value ?? d.value,
        taxRateBp: r ? r.taxRateBp : d.taxRateBp,
        auto: r?.auto ?? false,
        on: r?.active ?? false,
        canAdd: true,
      };
    });
    for (const r of order.surcharges) {
      if (!r.surchargeId || list.some((x) => x.id === r.surchargeId)) continue;
      list.push({
        id: r.surchargeId,
        name: r.name,
        type: r.type as Kind,
        value: r.value,
        taxRateBp: r.taxRateBp,
        auto: r.auto,
        on: r.active,
        canAdd: false,
      });
    }
    return list;
  }, [order, setup.surcharges]);
  const [on, setOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.on])),
  );
  const [busy, setBusy] = useState(false);
  if (!order) return null;

  const discount = value > 0 ? { type, value } : null;
  const result = preview(
    order,
    setup,
    discount,
    rows.filter((r) => on[r.id]).map((r) => ({ ...r, id: r.id })),
  );
  const before = preview(order, setup, null, []);
  const info = limitInfo(
    me.grants[P.VOID_DISCOUNT],
    "order",
    type,
    value,
    setup.settings.discountLimits,
  );
  const discountChanged =
    (current?.type ?? null) !== (value > 0 ? type : null) ||
    (current?.value ?? 0) !== value ||
    (value > 0 && (current?.reason ?? "") !== reason.trim());
  const feeChanges = rows.filter((r) => (on[r.id] ?? false) !== r.on);
  const tooMuch = type === "AMOUNT" && value > order.totals.itemsTotal;
  const missingReason = value > 0 && !reason.trim();

  async function apply() {
    if (!order) return;
    setBusy(true);
    let ok = true;
    if (discountChanged) {
      const r = await mutate((o) =>
        withApproval(
          { permission: P.VOID_DISCOUNT, what: "giảm giá cả đơn vượt hạn mức", userName: me.name },
          (approval) =>
            apiFetch(`/api/orders/${o.id}/discount`, {
              body: { version: o.version, type, value, reason: reason.trim() },
              approval,
            }),
        ),
      );
      ok = r !== undefined;
    }
    for (const f of ok ? feeChanges : []) {
      const r = await mutate((o) =>
        apiFetch(`/api/orders/${o.id}/surcharges`, {
          body: { version: o.version, surchargeId: f.id, active: on[f.id] ?? false },
        }),
      );
      if (r === undefined) ok = false;
    }
    setBusy(false);
    if (ok) {
      toast.success("Đã cập nhật đơn", `Tổng phải trả ${formatMoney(result.total)}đ`);
      onClose();
    }
  }

  const fmt = (n: number) => formatMoney(n);
  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title="Giảm giá cả đơn và thu khác"
      description={`${title} · ${order.code} · tiền hàng ${fmt(order.totals.itemsTotal)}`}
    >
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="flex flex-col gap-3">
            <h3 className="text-[15px] font-bold">Giảm giá cả đơn</h3>
            <ValuePicker
              type={type}
              value={value}
              onType={setType}
              onValue={setValue}
              presets={ORDER_PRESETS}
              max={order.totals.itemsTotal}
            />
            {value > 0 ? (
              <>
                <div className="text-sm font-semibold">
                  Lý do <span className="text-danger-700">*</span>
                </div>
                <ReasonPicker kind="DISCOUNT" value={reason} onChange={setReason} />
              </>
            ) : null}
            {tooMuch ? (
              <p className="text-sm font-semibold text-danger-700">
                Giảm nhiều hơn tiền hàng ({fmt(order.totals.itemsTotal)}đ)
              </p>
            ) : current && !discountChanged ? (
              <p className="text-[13px] text-subtle">
                Đang giảm {adjustmentText(current.type, current.value)} · {current.by ?? "?"} áp
                dụng
                {current.approvedBy ? `, ${current.approvedBy} duyệt` : ""}
              </p>
            ) : value > 0 || discountChanged ? (
              <p
                className={cn(
                  "rounded-[12px] border px-3.5 py-2.5 text-[13px]",
                  info.needPin
                    ? "border-danger-100 bg-danger-50 text-danger-700"
                    : "border-brand-100 bg-brand-50 text-brand-700",
                )}
              >
                {info.text}
              </p>
            ) : null}
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-[15px] font-bold">Thu khác</h3>
            {rows.length === 0 ? (
              <p className="text-sm text-subtle">
                Quán chưa khai báo khoản thu khác (Quản lý → Cài đặt chung → Thuế, thu khác).
              </p>
            ) : null}
            {rows.map((r) => {
              const amount = result.surcharges.find((s) => s.id === r.id)?.amount ?? 0;
              const active = on[r.id] ?? false;
              return (
                <div
                  key={r.id}
                  className={cn(
                    "flex items-center gap-3 rounded-[12px] border px-3 py-2.5",
                    active ? "border-brand-100 bg-brand-50/40" : "border-line",
                  )}
                >
                  <Switch
                    checked={active}
                    disabled={!active && !r.canAdd}
                    onChange={(v) => setOn((o) => ({ ...o, [r.id]: v }))}
                    label={`${active ? "Tắt" : "Bật"} ${r.name}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{r.name}</span>
                    <span className="block text-xs text-subtle">
                      {adjustmentText(r.type, r.value)}
                      {r.type === "PERCENT" ? " × (tiền hàng − giảm giá)" : " mỗi đơn"}
                      {r.auto ? " · tự áp dụng cho đơn này" : ""}
                    </span>
                  </span>
                  <span className="num text-sm font-semibold">
                    {active ? `+${fmt(amount)}` : "Tắt"}
                  </span>
                </div>
              );
            })}
          </section>
        </div>
        <aside className="flex flex-col gap-2 self-start rounded-[16px] bg-sunk/70 p-4">
          <div className="text-xs font-bold tracking-wide text-subtle uppercase">
            Cách tính · đúng thứ tự
          </div>
          <Line label="1. Tiền hàng" value={fmt(result.itemsTotal)} />
          <Line
            label={`2. Giảm giá cả đơn${discount && type === "PERCENT" ? ` ${adjustmentText(type, value)}` : ""}`}
            value={result.orderDiscount ? `−${fmt(result.orderDiscount)}` : "0"}
            tone="danger"
          />
          {result.surcharges.length ? (
            result.surcharges.map((s) => (
              <Line key={s.id ?? s.name} label={`3. ${s.name}`} value={`+${fmt(s.amount)}`} />
            ))
          ) : (
            <Line label="3. Thu khác" value="0" />
          )}
          <Line
            label="4. Thuế GTGT"
            value={
              result.taxAdded
                ? `+${fmt(result.taxAdded)}`
                : result.taxTotal
                  ? `đã gồm ${fmt(result.taxTotal)}`
                  : "—"
            }
          />
          {setup.settings.tax.roundingStep > 1 && !order.appOrderCode ? (
            <Line
              label={`5. Làm tròn đến ${fmt(setup.settings.tax.roundingStep)}đ`}
              value={`${result.rounding >= 0 ? "+" : "−"}${fmt(Math.abs(result.rounding))}`}
            />
          ) : null}
          <div className="my-1 h-px bg-line" />
          <div className="flex items-baseline justify-between">
            <span className="font-semibold">Tổng phải trả</span>
            <span className="num text-[26px] font-bold text-brand-700" data-testid="tong-xem-truoc">
              {fmt(result.total)}đ
            </span>
          </div>
          {result.total !== before.total ? (
            <div className="num text-xs text-subtle">
              Trước khi giảm giá, thu khác: {fmt(before.total)}đ
            </div>
          ) : null}
          <div className="mt-2 flex gap-2">
            <Button size="lg" className="flex-1" onClick={onClose}>
              Hủy
            </Button>
            <Button
              size="lg"
              variant="primary"
              className="flex-[2]"
              loading={busy}
              disabled={
                !info.allowed ||
                tooMuch ||
                missingReason ||
                (!discountChanged && feeChanges.length === 0)
              }
              onClick={() => void apply()}
              data-testid="ap-dung-giam-gia"
            >
              {info.needPin && discountChanged ? "Duyệt và áp dụng" : "Áp dụng"}
            </Button>
          </div>
        </aside>
      </div>
    </Dialog>
  );
}

function Line({ label, value, tone }: { label: string; value: string; tone?: "danger" }) {
  return (
    <div
      className={cn(
        "num flex justify-between gap-3 text-sm",
        tone === "danger" && value !== "0" && "text-danger-700",
      )}
    >
      <span>{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}

// ───────────────────────────── Giảm giá món, sửa giá ─────────────────────────────

export function ItemDiscountDialog({ line, onClose }: { line: OrderLine; onClose: () => void }) {
  const { setup, me, mutate, catalog, setDialog } = usePos();
  const product = catalog.products.find((p) => p.id === line.productId);
  const title = useOrderTitle();
  const withApproval = useApproval();
  const canPrice = !!me.grants[P.PRICE_EDIT];
  const [tab, setTab] = useState<"discount" | "price">("discount");
  const [type, setType] = useState<Kind>(
    line.discount && line.discountRate == null ? "AMOUNT" : "PERCENT",
  );
  const [value, setValue] = useState(line.discountRate ?? line.discount ?? 0);
  const [reason, setReason] = useState(line.discountReason ?? "");
  const [price, setPrice] = useState<number | null>(line.unitPrice);
  const [priceReason, setPriceReason] = useState(line.priceReason ?? "");
  const [busy, setBusy] = useState(false);

  const qty = Math.round((line.quantity - line.returnedQty) * 1000);
  const gross = lineAmount(line.unitPrice + line.modifierTotal, qty);
  const cut = type === "PERCENT" ? mulRatio(gross, value, 10000) : Math.min(value, gross);
  const info = limitInfo(
    me.grants[P.VOID_DISCOUNT],
    "item",
    type,
    value,
    setup.settings.discountLimits,
  );
  const original = line.originalPrice ?? line.unitPrice;
  const curType: Kind | null = line.discount
    ? line.discountRate != null
      ? "PERCENT"
      : "AMOUNT"
    : null;
  const curValue = curType === "PERCENT" ? line.discountRate! : (line.discount ?? 0);
  const changed =
    (value > 0 ? type : null) !== curType ||
    (value > 0 && value !== curValue) ||
    (value > 0 && reason.trim() !== (line.discountReason ?? ""));
  const backToOriginal = price === original && line.originalPrice != null;

  async function saveDiscount() {
    setBusy(true);
    const r = await mutate(
      (o) =>
        withApproval(
          { permission: P.VOID_DISCOUNT, what: "giảm giá món vượt hạn mức", userName: me.name },
          (approval) =>
            apiFetch(`/api/orders/${o.id}/items/${line.id}/discount`, {
              body: { version: o.version, type, value, reason: reason.trim() },
              approval,
            }),
        ),
      { ok: value ? `Đã giảm ${formatMoney(cut)}đ cho ${line.name}` : "Đã bỏ giảm giá món" },
    );
    setBusy(false);
    if (r) onClose();
  }

  async function savePrice() {
    if (price === null) return;
    setBusy(true);
    const r = await mutate(
      (o) =>
        withApproval(
          { permission: P.PRICE_EDIT, what: "sửa giá món", userName: me.name },
          (approval) =>
            apiFetch(`/api/orders/${o.id}/items/${line.id}/price`, {
              body: { version: o.version, unitPrice: price, reason: priceReason.trim() },
              approval,
            }),
        ),
      { ok: backToOriginal ? "Đã trả về giá gốc" : `Đã sửa giá ${line.name}` },
    );
    setBusy(false);
    if (r) onClose();
  }

  const qtyText = formatQty(qty);
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Giảm giá món · sửa giá"
      description={`${qtyText} × ${line.name} · ${formatMoney(gross)} · ${title}`}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Đóng
          </Button>
          {tab === "discount" ? (
            <Button
              size="lg"
              variant="primary"
              loading={busy}
              disabled={
                !info.allowed ||
                (value > 0 && !reason.trim()) ||
                (type === "AMOUNT" && value > gross) ||
                !changed
              }
              onClick={() => void saveDiscount()}
              data-testid="luu-giam-gia-mon"
            >
              {value === 0 && line.discount
                ? "Bỏ giảm giá"
                : info.needPin
                  ? "Tiếp tục · cần duyệt"
                  : "Áp dụng giảm giá"}
            </Button>
          ) : (
            <Button
              size="lg"
              variant="primary"
              loading={busy}
              disabled={
                price === null ||
                price === line.unitPrice ||
                (!backToOriginal && price !== original && !priceReason.trim())
              }
              onClick={() => void savePrice()}
              data-testid="luu-sua-gia"
            >
              {backToOriginal ? "Trả về giá gốc" : "Lưu giá mới"}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Pills
          value={tab}
          onChange={setTab}
          items={[
            { value: "discount", label: "Giảm giá món" },
            ...(canPrice ? [{ value: "price" as const, label: "Sửa giá" }] : []),
          ]}
        />
        {line.children.length ? (
          <p className="text-[13px] text-subtle">Combo giảm giá, sửa giá trên cả combo.</p>
        ) : null}
        {tab === "discount" ? (
          <>
            <ValuePicker
              type={type}
              value={value}
              onType={setType}
              onValue={setValue}
              presets={ITEM_PRESETS}
              max={gross}
            />
            <div className="num flex justify-between rounded-[12px] bg-sunk/70 px-3.5 py-3 text-[15px]">
              <span className="text-ink-2">
                {formatMoney(gross)} → giảm {formatMoney(cut)}
              </span>
              <b className="text-brand-700">{formatMoney(gross - cut)}đ</b>
            </div>
            {value > 0 ? (
              <>
                <div className="text-sm font-semibold">
                  Lý do <span className="text-danger-700">*</span>
                </div>
                <ReasonPicker kind="DISCOUNT" value={reason} onChange={setReason} />
              </>
            ) : null}
            {type === "AMOUNT" && value > gross ? (
              <p className="text-sm font-semibold text-danger-700">
                Giảm nhiều hơn thành tiền của món
              </p>
            ) : !changed && line.discount ? (
              <p className="text-[13px] text-subtle">
                Đang giảm {formatMoney(line.discount)}
                {line.discountApprovedBy ? ` · ${line.discountApprovedBy} duyệt` : ""}
              </p>
            ) : value > 0 ? (
              <p
                className={cn(
                  "text-[13px] font-semibold",
                  info.needPin ? "text-danger-700" : "text-brand-700",
                )}
              >
                {type === "PERCENT"
                  ? "Giảm theo % tự tính lại khi đổi số lượng. "
                  : "Giảm số tiền cố định cho cả dòng. "}
                {info.text}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">
                  Đơn giá mới{line.byWeight ? ` (mỗi ${line.unit})` : ""}
                </span>
                <MoneyInput value={price} onChange={setPrice} className="h-12 text-lg" autoFocus />
              </label>
              <div className="flex flex-col justify-end gap-1 text-sm text-subtle">
                <span>
                  Giá gốc: <b className="num text-ink">{formatMoney(original)}đ</b>
                </span>
                {line.originalPrice != null ? (
                  <span>
                    Đang sửa thành {formatMoney(line.unitPrice)}đ
                    {line.priceReason ? ` · ${line.priceReason}` : ""}
                  </span>
                ) : null}
                {line.originalPrice != null && price !== original ? (
                  <button
                    type="button"
                    className="self-start font-semibold text-brand-700 hover:underline"
                    onClick={() => setPrice(original)}
                  >
                    Dùng lại giá gốc
                  </button>
                ) : null}
              </div>
            </div>
            {price !== null && price !== original ? (
              <>
                <div className="text-sm font-semibold">
                  Lý do <span className="text-danger-700">*</span>
                </div>
                <ReasonPicker kind="DISCOUNT" value={priceReason} onChange={setPriceReason} />
              </>
            ) : null}
            <p className="text-[13px] text-subtle">
              {me.grants[P.PRICE_EDIT] === "APPROVAL"
                ? "Thu ngân sửa giá cần quản lý nhập PIN để duyệt. "
                : ""}
              Giá gốc được giữ để đối chiếu; thao tác ghi vào nhật ký. Giá mới chỉ dùng cho dòng món
              này.
            </p>
            {product ? (
              <button
                type="button"
                className="self-start text-sm font-semibold text-brand-700 hover:underline"
                onClick={() => setDialog({ kind: "listed-price", product })}
              >
                Sửa giá niêm yết của món trên thực đơn…
              </button>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}
