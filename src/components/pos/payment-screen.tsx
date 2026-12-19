"use client";
import { converted, minorUnits } from "@/modules/extensions/currency";

import { useEffect, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import {
  ArrowLeft,
  Banknote,
  BadgePercent,
  CheckCircle2,
  CreditCard,
  Delete,
  Landmark,
  Printer,
  Smartphone,
  Split,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Button, Spinner } from "@/components/ui/button";
import { Checkbox, Field, Input, Switch, Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { formatMoney, formatQty, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { awayOrderName } from "@/modules/orders/label";
import { taxRateLabel } from "@/modules/orders/pricing";
import { adjustmentText } from "@/modules/orders/adjustment-text";
import { CARD_TYPES } from "@/modules/payments/labels";
import { splitShares } from "@/modules/payments/split";
import { buildVietQr, transferContent } from "@/modules/payments/vietqr";
import { TaxBlock } from "./tax-block";
import { OrderDiscountDialog } from "./discount-dialogs";
import { CustomerDialog, SplitEvenDialog, VoidPaymentDialog } from "./payment-dialogs";
import { Wallet, Deals, type Credit } from "./crm-dialogs";
import { usePos } from "./pos-app";
import type { OrderView } from "./types";

// Màn thanh toán (1B.3.3 đến 1B.3.15), theo màn "Thanh toán" của bộ giao diện: cột hóa đơn,
// cột nhập tiền theo hình thức, cột các khoản đã thu. Mỗi lần thu lưu ngay; thu đủ thì đơn hoàn tất,
// in hóa đơn, mở két, bàn trống (KE-HOACH 5.4).

type Kind = "CASH" | "BANK" | "CARD" | "APP";
type Sub =
  | "wallet"
  | "deals"
  | "customer"
  | "split"
  | "discount"
  | { void: OrderView["payments"][number] }
  | null;

interface PayResult {
  completed: boolean;
  change: number;
  remaining: number;
  printError: string | null;
}

interface Done {
  order: OrderView;
  change: number;
  printError: string | null;
}

const KIND_ICON: Record<Kind, typeof Banknote> = {
  CASH: Banknote,
  BANK: Landmark,
  CARD: CreditCard,
  APP: Smartphone,
};

const TAX_CODE = /^(\d{10}(-\d{3})?|\d{12})$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Gợi ý tiền khách đưa: đúng số, rồi làm tròn lên các mệnh giá thường gặp. */
function cashSuggestions(target: number) {
  const out = [target];
  for (const step of [10000, 50000, 100000, 200000, 500000, 1000000]) {
    const v = Math.ceil(target / step) * step;
    if (v > target && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 5);
}

function useQrImage(data: string | null) {
  const [img, setImg] = useState<{ data: string; url: string } | null>(null);
  useEffect(() => {
    if (!data) return;
    let alive = true;
    void QRCode.toDataURL(data, { margin: 1, width: 320, errorCorrectionLevel: "M" }).then(
      (url) => alive && setImg({ data, url }),
    );
    return () => {
      alive = false;
    };
  }, [data]);
  return img && img.data === data ? img.url : null;
}

/**
 * `orderId`: mở cho một đơn cụ thể vừa chọn (hóa đơn vừa tách để thanh toán trước một số món);
 * đơn đó chưa tải xong thì chờ, không hiện nhầm đơn cũ.
 */
export function PaymentScreen({ orderId, onClose }: { orderId?: string; onClose: () => void }) {
  const { order, setup, me, printers, mutate, selectOrder, setDialog, printProvisional } = usePos();
  const [pickedKind, setKind] = useState<Kind | null>(null); // null: hình thức chọn sẵn của đơn
  const [entry, setEntry] = useState<number | null>(null); // null: dùng số mặc định
  const [splitCount, setSplitCount] = useState<number | null>(null);
  const [splitPick, setSplitPick] = useState<number | null>(null);
  const [terminal, setTerminal] = useState("");
  const [cardType, setCardType] = useState<string>("");
  const [approvalCode, setApprovalCode] = useState("");
  const [last4, setLast4] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [print, setPrint] = useState(setup.payment.autoPrint);
  const [drawer, setDrawer] = useState(setup.payment.openDrawerOnCash);
  const [invoiceOn, setInvoiceOn] = useState(false);
  const [buyer, setBuyer] = useState({
    taxCode: "",
    company: "",
    address: "",
    email: "",
    buyerName: "",
  });
  const [busy, setBusy] = useState(false);
  const [sub, setSub] = useState<Sub>(null);
  const [done, setDone] = useState<Done | null>(null);

  const loading = !!orderId && !done && order?.id !== orderId;
  const [slow, setSlow] = useState(false); // chờ quá lâu thì coi như đơn không mở được
  useEffect(() => {
    if (!loading) return;
    const t = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(t);
  }, [loading]);
  const o = done?.order ?? (loading ? null : order);
  // "App đối soát" chỉ dùng cho đơn từ app và đứng đầu ở đơn đó (2.7.2)
  const isApp = !!o?.appOrderCode;
  const methods = isApp
    ? [...setup.payment.methods].sort((a, b) => Number(b.kind === "APP") - Number(a.kind === "APP"))
    : setup.payment.methods.filter((m) => m.kind !== "APP");
  const kind: Kind =
    pickedKind ??
    ((isApp
      ? methods[0]
      : (methods.find((m) => m.kind === setup.payment.defaultMethod) ?? methods[0])
    )?.kind as Kind | undefined) ??
    "CASH";
  const method = methods.find((m) => m.kind === kind) ?? null;
  const total = o?.totals.total ?? 0;
  const paid = o?.totals.paidTotal ?? 0;
  const remaining = Math.max(0, total - paid);
  const pendingDeposit = Math.min(o?.deposit ?? 0, remaining);
  const due = remaining - pendingDeposit;

  // Chia đều (1B.3.7): đọc lại từ các khoản đã thu để mở lại màn vẫn đúng người đã trả
  const splitPaid = o?.payments.filter((p) => p.splitCount) ?? [];
  const count = splitPaid[0]?.splitCount ?? splitCount;
  const splitBase =
    total -
    pendingDeposit -
    (o?.payments.filter((p) => !p.splitCount).reduce((s, p) => s + p.amount, 0) ?? 0);
  const shares = count ? splitShares(Math.max(0, splitBase), count) : [];
  const paidIdx = new Set(splitPaid.map((p) => p.splitIndex));
  const firstUnpaid = shares.findIndex((_, i) => !paidIdx.has(i + 1)) + 1 || null;
  const pick = count ? (splitPick && !paidIdx.has(splitPick) ? splitPick : firstUnpaid) : null;
  const target = pick ? Math.min(shares[pick - 1] ?? 0, due) : due;

  const defaultEntry =
    kind === "CASH" && setup.payment.defaultAmount === "empty" && !pick ? 0 : target;
  const [currency, currencySet] = useState("VND"),
    [original, originalSet] = useState("");
  const fx = kind === "CASH" ? o?.exchange.find((r) => r.code === currency) : undefined;
  const minor = fx ? minorUnits(original, fx.code) : null;
  const shown = fx ? converted(minor ?? 0, fx.code, fx.rate) : (entry ?? defaultEntry);
  // Tiền mặt: số nhập là tiền khách đưa; hình thức khác: số nhập là số tiền thu
  const amount = kind === "CASH" ? Math.min(shown, target) : pick ? target : shown;
  const change = kind === "CASH" ? Math.max(0, shown - target) : 0;

  const bank = kind === "BANK" ? (method?.bank ?? null) : null;
  const qrData = o?.deposit
    ? null
    : bank && amount > 0 && amount <= remaining && o
      ? buildVietQr({ bin: bank.bankBin, accountNo: bank.accountNo, amount, content: o.code })
      : null;
  const qrImg = useQrImage(qrData);
  const receiptPrinter = printers.find((p) => p.receipt) ?? null;

  const buyerErrors = invoiceOn
    ? {
        taxCode: TAX_CODE.test(buyer.taxCode.trim())
          ? null
          : "10 chữ số (chi nhánh thêm -XXX) hoặc 12 chữ số",
        company: buyer.company.trim() ? null : "Chưa nhập tên đơn vị",
        email: !buyer.email.trim() || EMAIL.test(buyer.email.trim()) ? null : "Email không hợp lệ",
      }
    : { taxCode: null, company: null, email: null };
  const buyerOk = !buyerErrors.taxCode && !buyerErrors.company && !buyerErrors.email;

  // Lý do chưa bấm được nút thu
  let blocked: string | null = null;
  if (!method) blocked = "Chưa có hình thức thanh toán nào đang dùng";
  else if (o?.deposit && remaining > 0) blocked = "Trừ tiền cọc trước khi nhận thêm tiền";
  else if (remaining <= 0) blocked = "Đã thu đủ";
  else if (amount <= 0) blocked = kind === "CASH" ? "Nhập tiền khách đưa" : "Nhập số tiền";
  else if (amount > remaining)
    blocked = `Chỉ tiền mặt mới thu dư; số này lớn hơn số còn phải thu ${formatMoney(remaining)}đ`;
  else if (kind === "CASH" && pick && shown < target) blocked = "Khách đưa chưa đủ phần người này";
  else if (kind === "BANK" && !confirmed) blocked = "Đánh dấu đã thấy tiền về";
  else if (kind === "CARD" && method.terminals.length && !terminal) blocked = "Chọn máy POS";
  else if (kind === "CARD" && !cardType) blocked = "Chọn loại thẻ";
  else if (kind === "CARD" && !/^[A-Za-z0-9]{4,12}$/.test(approvalCode.trim()))
    blocked = "Nhập mã chuẩn chi trên phiếu POS";
  else if (kind === "CARD" && last4 && !/^\d{4}$/.test(last4)) blocked = "4 số cuối chưa đúng";
  else if (kind === "CARD" && !confirmed) blocked = "Xác nhận máy POS đã in phiếu thành công";
  else if (invoiceOn && !buyerOk) blocked = "Thông tin hóa đơn công ty chưa đủ";

  const completing = amount === remaining && remaining > 0;
  const primaryLabel = !method
    ? "Thu tiền"
    : kind === "CASH"
      ? shown >= target
        ? `Thu ${formatMoney(amount)} tiền mặt${completing ? " và hoàn tất" : ""}`
        : `Ghi nhận tiền mặt ${formatMoney(amount)}`
      : kind === "BANK"
        ? `Đã nhận tiền · ${formatMoney(amount)}${completing ? " · hoàn tất" : ""}`
        : `Ghi nhận ${kind === "APP" ? "" : `${method.name.toLowerCase()} · `}${formatMoney(amount)}${completing ? " · hoàn tất" : ""}`;

  function resetEntry() {
    currencySet("VND");
    originalSet("");
    setEntry(null);
    setConfirmed(false);
    setApprovalCode("");
    setLast4("");
    setSplitPick(null);
  }

  function chooseKind(k: Kind) {
    currencySet("VND");
    originalSet("");
    setKind(k);
    setEntry(null);
    setConfirmed(false);
  }

  const [lookingUp, setLookingUp] = useState(false);
  async function lookupTaxCode() {
    setLookingUp(true);
    try {
      const r = await apiFetch<
        { found: true; name: string; address: string } | { found: false; message: string }
      >(`/api/einvoices/tax-code?code=${encodeURIComponent(buyer.taxCode.trim())}`);
      if (r.found) setBuyer((b) => ({ ...b, company: r.name, address: r.address }));
      else toast.error(r.message);
    } catch {
      toast.error("Không tra cứu được, nhập tay");
    } finally {
      setLookingUp(false);
    }
  }

  const buyerBody = () =>
    invoiceOn
      ? {
          taxCode: buyer.taxCode.trim(),
          company: buyer.company.trim(),
          address: buyer.address.trim(),
          email: buyer.email.trim(),
          buyerName: buyer.buyerName.trim(),
        }
      : null;

  /** Thu đủ: lấy lại đơn đã hoàn tất để hiện màn "Đã thu đủ" (đơn không còn trong danh sách đang mở). */
  async function finishWith(r: PayResult, cur: OrderView) {
    let view = cur;
    try {
      view = (await apiFetch<{ order: OrderView }>(`/api/orders/${cur.id}`)).order;
    } catch {
      /* mạng chập chờn: hiện theo đơn đang có */
    }
    setDone({ order: view, change: r.change, printError: r.printError });
  }

  async function crmPay(crm: Credit, amount: number) {
    if (busy || !o) return false;
    if (invoiceOn && !buyerOk) {
      toast.error("Thông tin hóa đơn công ty chưa đủ");
      return false;
    }
    setBusy(true);
    const r = await mutate(async (cur) => {
      const res = await apiFetch<PayResult>("/api/orders/" + cur.id + "/payments", {
        body: { version: cur.version, amount, crm, buyer: buyerBody(), print, openDrawer: false },
        idempotencyKey: newKey("credit"),
      });
      if (res.completed) await finishWith(res, cur);
      return res;
    });
    setBusy(false);
    if (!r) return false;
    resetEntry();
    toast.success("Đã ghi nhận " + formatMoney(amount) + "đ");
    return true;
  }
  async function collect() {
    if (blocked || busy || !method || !o) return;
    setBusy(true);
    const body = {
      methodId: method.id,
      amount,
      foreign: fx ? { code: fx.code, rateId: fx.rateId, minor } : undefined,
      received: kind === "CASH" && !fx ? Math.max(shown, amount) : null,
      cardType: kind === "CARD" ? cardType : null,
      approvalCode: kind === "CARD" ? approvalCode.trim() : null,
      cardLast4: kind === "CARD" ? last4 || null : null,
      terminal: kind === "CARD" ? terminal || null : null,
      split: pick && count ? { index: pick, count } : null,
      buyer: buyerBody(),
      print,
      openDrawer: drawer,
    };
    const label = kind === "CARD" ? "thẻ" : method.name.toLowerCase();
    const r = await mutate(async (cur) => {
      const res = await apiFetch<PayResult>(`/api/orders/${cur.id}/payments`, {
        body: { ...body, version: cur.version },
        idempotencyKey: newKey("pay"),
      });
      if (res.completed) await finishWith(res, cur);
      return res;
    });
    setBusy(false);
    if (!r) return;
    resetEntry();
    if (r.completed) return;
    toast.success(
      `Đã thu ${label} ${formatMoney(amount)}đ`,
      r.change
        ? `Tiền thừa trả khách ${formatMoney(r.change)}đ`
        : `Còn phải thu ${formatMoney(r.remaining)}đ`,
    );
    if (r.printError) toast.error("Chưa mở được két", r.printError);
  }

  async function completeZero() {
    if (busy || !o) return;
    if (invoiceOn && !buyerOk) return toast.error("Thông tin hóa đơn công ty chưa đủ");
    setBusy(true);
    await mutate(async (cur) => {
      const res = await apiFetch<PayResult>(`/api/orders/${cur.id}/complete`, {
        body: { version: cur.version, buyer: buyerBody(), print, openDrawer: drawer },
        idempotencyKey: newKey("done"),
      });
      await finishWith({ ...res, change: 0, remaining: 0 }, cur);
      return res;
    });
    setBusy(false);
  }

  async function reprint() {
    if (!done) return;
    try {
      const r = await apiFetch<{ printer: string }>(`/api/orders/${done.order.id}/receipt`, {
        body: {},
      });
      toast.success("Đã gửi in lại hóa đơn", r.printer);
    } catch (e) {
      toast.error("Chưa in lại được", e instanceof Error ? e.message : String(e));
    }
  }

  function finish() {
    onClose();
    selectOrder(null);
  }

  // Bàn phím: số và xóa vào ô tiền, Enter là nút chính, Esc quay lại đơn
  const primary = done ? finish : remaining <= 0 ? completeZero : collect;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sub) return;
      const el = e.target as HTMLElement | null;
      const typing = !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
      if (e.key === "Escape") {
        e.preventDefault();
        if (done) finish();
        else onClose();
        return;
      }
      if (e.key === "Enter" && done) {
        e.preventDefault();
        finish();
        return;
      }
      if (
        e.key === "Enter" &&
        // Ô nhập, nút trong vùng nhập tiền (bàn phím số, gợi ý tiền, hình thức) thì Enter là nút chính;
        // nút khác (nút chính, hộp thoại) giữ cách bấm thường
        (!el ||
          el === document.body ||
          el.dataset.payRoot != null ||
          !!el.closest('[data-enter="pay"]'))
      ) {
        e.preventDefault();
        void primary();
        return;
      }
      if (typing || done || fx) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        typeDigits(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setEntry((v) => Math.floor((v ?? shown) / 10));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function typeDigits(d: string) {
    setEntry((v) => {
      const next = Number(`${v ?? ""}${d}`.replace(/^0+(?=\d)/, ""));
      return next > 99_999_999_999 ? v : next;
    });
  }

  if (!o && loading && !slow) {
    return (
      <Overlay>
        <div className="m-auto flex items-center gap-3 text-[15px] text-subtle">
          <Spinner /> Đang mở hóa đơn…
        </div>
      </Overlay>
    );
  }

  if (!o) {
    return (
      <Overlay>
        <div className="m-auto flex flex-col items-center gap-3 text-center">
          <p className="text-[17px] font-semibold">Đơn không còn mở.</p>
          <p className="text-sm text-subtle">Có thể máy khác vừa thu tiền hoặc hủy đơn này.</p>
          <Button variant="primary" onClick={finish}>
            Về sơ đồ bàn
          </Button>
        </div>
      </Overlay>
    );
  }

  const where = o.tables.length ? o.tables.map((t) => t.name).join(" + ") : awayOrderName(o);

  const header = (
    <header className="flex flex-wrap items-center gap-3 bg-brand-950 px-4 py-2.5 text-white lg:px-5">
      {!done ? (
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 items-center gap-1.5 rounded-[10px] bg-white/10 px-3 text-sm font-semibold hover:bg-white/15"
        >
          <ArrowLeft size={16} /> Quay lại đơn
        </button>
      ) : null}
      <h1 className="text-[18px] font-bold">Thanh toán · {where}</h1>
      <span className="text-[13px] text-white/70">
        {o.code} · {o.guestCount} khách · mở lúc {formatTime(o.openedAt)}
        {o.staff ? ` · ${o.staff}` : ""}
      </span>
      <span className="ml-auto rounded-full bg-white/10 px-3 py-1.5 text-[13px]">
        Thu ngân: {me.name}
      </span>
    </header>
  );

  if (done) {
    return (
      <Overlay>
        {header}
        <DoneView done={done} where={where} onReprint={reprint} onFinish={finish} />
      </Overlay>
    );
  }

  const lines = o.items.filter((i) => i.status !== "CANCELLED" && i.status !== "PENDING_CONFIRM");
  const t = o.totals;

  return (
    <Overlay>
      {header}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(300px,1fr)_minmax(400px,1.3fr)_minmax(300px,1fr)] lg:overflow-hidden">
        {/* Cột 1: hóa đơn */}
        <section className="thin-scroll flex min-h-0 flex-col gap-4 overflow-y-auto border-line bg-white px-5 py-4 lg:border-r">
          <div className="flex flex-col divide-y divide-line-soft" data-testid="tt-mon">
            {lines.map((l) => (
              <div key={l.id} className="flex items-start gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{l.name}</div>
                  <div className="num text-xs text-subtle">
                    {formatQty(Math.round((l.quantity - l.returnedQty) * 1000))}
                    {l.unit === "kg" ? " kg" : ""} × {formatMoney(l.unitPrice + l.modifierTotal)}
                    {l.discount ? ` · giảm ${formatMoney(l.discount)}` : ""}
                    {" · "}
                    {taxRateLabel(l.taxRateBp)}
                  </div>
                </div>
                <span className="num shrink-0 font-semibold">{formatMoney(l.amount)}</span>
              </div>
            ))}
          </div>
          <dl className="flex flex-col gap-1 border-t border-line-soft pt-3 text-sm text-ink-2">
            <Line label="Tiền hàng" value={formatMoney(t.itemsTotal)} />
            {t.orderDiscount ? (
              <Line
                label={
                  o.benefits?.total
                    ? "Giảm giá và ưu đãi"
                    : `Giảm giá đơn${o.discount?.type === "PERCENT" ? ` ${adjustmentText("PERCENT", o.discount.value)}` : ""}`
                }
                value={`−${formatMoney(t.orderDiscount)}`}
                danger
              />
            ) : null}
            {t.surcharges.map((s) =>
              s.amount ? (
                <Line key={s.name} label={s.name} value={`+${formatMoney(s.amount)}`} />
              ) : null,
            )}
            {t.taxAdded ? (
              <Line label="Thuế GTGT cộng thêm" value={`+${formatMoney(t.taxAdded)}`} />
            ) : null}
            {t.rounding ? (
              <Line
                label="Làm tròn"
                value={`${t.rounding > 0 ? "+" : "−"}${formatMoney(Math.abs(t.rounding))}`}
              />
            ) : null}
          </dl>
          <div>
            <div className="flex items-end justify-between">
              <span className="text-[15px] font-semibold">Khách cần trả</span>
              <span
                className="num text-[30px] leading-none font-bold text-brand-700"
                data-testid="tt-tong"
              >
                {formatMoney(total)}đ
              </span>
            </div>
            <TaxBlock totals={t} defaultOpen />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {isApp ? null : (
              <SideButton
                icon={<Users size={16} />}
                onClick={() => setSub("split")}
                active={!!count}
              >
                {count ? `Chia đều ${count} người` : "Chia đều"}
              </SideButton>
            )}
            <SideButton icon={<Printer size={16} />} onClick={() => void printProvisional()}>
              In tạm tính{o.provisionalCount ? ` (${o.provisionalCount})` : ""}
            </SideButton>
            <SideButton
              icon={<BadgePercent size={16} />}
              onClick={() => setSub("discount")}
              active={!!o.discount}
            >
              Giảm giá, thu khác
            </SideButton>
            {isApp ? null : (
              <SideButton
                icon={<Split size={16} />}
                onClick={() => setDialog({ kind: "table-ops", tab: "split", pay: true })}
                disabled={paid > 0}
                title={paid > 0 ? "Đơn đã thu một phần, không tách được" : undefined}
              >
                Tách hóa đơn
              </SideButton>
            )}
          </div>

          <div className="grid gap-2">
            {o.deposit > 0 && remaining > 0 && (
              <Button
                variant="gold"
                loading={busy}
                onClick={() => crmPay({ kind: "DEPOSIT" }, Math.min(o.deposit, remaining))}
              >
                Trừ tiền cọc · {formatMoney(Math.min(o.deposit, remaining))}đ
              </Button>
            )}
            {o.deposit > remaining && (
              <p className="text-sm font-bold text-danger-700">
                Hoàn cọc thừa cho khách {formatMoney(o.deposit - remaining)}đ
              </p>
            )}
            <Button disabled={!!paid} onClick={() => setSub("deals")}>
              Khuyến mại, mã giảm giá
            </Button>
            {o.benefits?.total ? (
              <div className="text-sm text-brand-700">
                {[
                  o.benefits.tier ? o.benefits.tierName : "",
                  ...o.benefits.applied.map((m) => m.name),
                ]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                · đã giảm {formatMoney(o.benefits.total)}đ
              </div>
            ) : null}
            {o.customer && !isApp && (
              <Button
                variant="soft"
                disabled={!!o.deposit || remaining <= 0}
                onClick={() => setSub("wallet")}
              >
                Điểm, thẻ trả trước, ghi nợ
              </Button>
            )}
          </div>
          <div className="flex items-center gap-3 rounded-[14px] border border-line px-3.5 py-3">
            <UserRound size={18} className={o.customer ? "text-brand-700" : "text-subtle"} />
            <div className="min-w-0 flex-1 text-sm">
              {o.customer ? (
                <>
                  <div className="font-semibold">{o.customer.name}</div>
                  <div className="num text-xs text-subtle">
                    {o.customer.phone} · {o.customer.tier ?? "Thành viên"} ·{" "}
                    {formatMoney(o.customer.points)} điểm
                  </div>
                  {o.customer.note && (
                    <div className="mt-1 text-xs text-gold-900">{o.customer.note}</div>
                  )}
                </>
              ) : (
                <span className="text-subtle">Chưa gắn khách hàng</span>
              )}
            </div>
            <Button
              size="sm"
              variant="soft"
              disabled={!!o.reservationId || !!o.totals.paidTotal}
              onClick={() => setSub("customer")}
            >
              {o.customer ? "Đổi" : "Gắn khách"}
            </Button>
          </div>

          <div className="flex flex-col gap-3 rounded-[14px] border border-line px-3.5 py-3">
            <Switch
              checked={invoiceOn}
              onChange={(v) => {
                setInvoiceOn(v);
                if (v && o.customer?.taxCode)
                  setBuyer({
                    company: o.customer.company,
                    taxCode: o.customer.taxCode,
                    address: o.customer.address,
                    email: o.customer.email,
                    buyerName: o.customer.name,
                  });
              }}
              text="Xuất hóa đơn công ty"
            />
            {invoiceOn ? (
              <div className="grid grid-cols-2 gap-2.5" data-testid="hoa-don-cong-ty">
                <Field
                  label="Mã số thuế"
                  required
                  error={buyer.taxCode ? buyerErrors.taxCode : null}
                >
                  <div className="flex gap-1.5">
                    <Input
                      inputMode="numeric"
                      value={buyer.taxCode}
                      onChange={(e) => setBuyer({ ...buyer, taxCode: e.target.value })}
                      placeholder="0312345678"
                    />
                    <Button
                      size="sm"
                      variant="soft"
                      className="h-auto shrink-0"
                      loading={lookingUp}
                      disabled={!TAX_CODE.test(buyer.taxCode.trim())}
                      onClick={() => void lookupTaxCode()}
                    >
                      Tra cứu
                    </Button>
                  </div>
                </Field>
                <Field label="Email nhận hóa đơn" error={buyerErrors.email}>
                  <Input
                    type="email"
                    value={buyer.email}
                    onChange={(e) => setBuyer({ ...buyer, email: e.target.value })}
                  />
                </Field>
                <Field label="Tên đơn vị" required className="col-span-2">
                  <Input
                    value={buyer.company}
                    onChange={(e) => setBuyer({ ...buyer, company: e.target.value })}
                    placeholder="Công ty TNHH…"
                  />
                </Field>
                <Field label="Địa chỉ" className="col-span-2">
                  <Input
                    value={buyer.address}
                    onChange={(e) => setBuyer({ ...buyer, address: e.target.value })}
                  />
                </Field>
                <Field label="Người mua hàng" className="col-span-2">
                  <Input
                    value={buyer.buyerName}
                    onChange={(e) => setBuyer({ ...buyer, buyerName: e.target.value })}
                  />
                </Field>
                <p className="col-span-2 text-xs text-subtle">
                  Bấm “Tra cứu” để điền tên, địa chỉ theo mã số thuế. Hóa đơn điện tử tự gửi khi thu
                  đủ.
                </p>
              </div>
            ) : null}
          </div>
        </section>

        {/* Cột 2: nhập tiền */}
        <section className="thin-scroll flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4">
          <div
            role="tablist"
            aria-label="Hình thức thanh toán"
            data-enter="pay"
            className="grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${Math.max(methods.length, 1)}, minmax(0, 1fr))`,
            }}
          >
            {methods.map((m) => {
              const Icon = KIND_ICON[m.kind as Kind];
              const on = m.kind === kind;
              return (
                <button
                  key={m.id}
                  role="tab"
                  aria-selected={on}
                  type="button"
                  onClick={() => chooseKind(m.kind as Kind)}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-[14px] border-2 px-1 py-1 text-center text-[13px] leading-tight font-semibold xl:text-[14px]",
                    on
                      ? "border-brand-700 bg-brand-700 text-white"
                      : "border-line-2 bg-white text-ink hover:bg-sunk",
                  )}
                >
                  <Icon size={18} />
                  {m.name}
                </button>
              );
            })}
          </div>

          {count ? (
            <div className="flex flex-col gap-2 rounded-[14px] border border-brand-200 bg-brand-50 px-3.5 py-3">
              <div className="flex items-center justify-between text-[13px] font-semibold text-brand-800">
                <span>
                  Chia đều {count} người · đã trả {paidIdx.size}/{count}
                </span>
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-white">
                  <div
                    className="h-full bg-brand-700"
                    style={{ width: `${(paidIdx.size / count) * 100}%` }}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {shares.map((s, i) => {
                  const idx = i + 1;
                  const isPaid = paidIdx.has(idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={isPaid}
                      onClick={() => (setSplitPick(idx), setEntry(null))}
                      className={cn(
                        "num flex h-10 items-center gap-1.5 rounded-[10px] border px-3 text-[13px] font-semibold",
                        isPaid
                          ? "border-transparent bg-white/60 text-subtle line-through"
                          : pick === idx
                            ? "border-brand-700 bg-white text-brand-800 ring-2 ring-brand-200"
                            : "border-brand-200 bg-white",
                      )}
                    >
                      {isPaid ? <CheckCircle2 size={14} className="text-brand-700" /> : null}
                      Người {idx} · {formatMoney(s)}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {kind === "CASH" ? (
            <div className="flex flex-col gap-3">
              {!!o.exchange.length && (
                <div className="flex gap-2">
                  <Select
                    aria-label="Loại tiền nhận"
                    value={currency}
                    onChange={(e) => {
                      currencySet(e.target.value);
                      originalSet("");
                      setEntry(null);
                    }}
                  >
                    <option value="VND">VND</option>
                    {o.exchange.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.code} × {Number(r.rate)}
                      </option>
                    ))}
                  </Select>
                  {fx && (
                    <Input
                      aria-label="Số ngoại tệ"
                      placeholder={fx.code}
                      inputMode="decimal"
                      value={original}
                      onChange={(e) => originalSet(e.target.value)}
                    />
                  )}
                </div>
              )}
              {fx && original && minor === null && <p>Kiểm tra số chữ số thập phân.</p>}
              <AmountBox
                label={pick ? `Người ${pick} đưa` : "Khách đưa"}
                value={shown}
                sub={
                  shown >= target ? (
                    <span>
                      Tiền thừa trả khách{" "}
                      <b className="num text-[22px] text-gold-700" data-testid="tien-thua">
                        {formatMoney(change)}đ
                      </b>
                    </span>
                  ) : shown > 0 ? (
                    <span className="text-warn-900">
                      Thu trước {formatMoney(shown)}đ, còn {formatMoney(target - shown)}đ
                    </span>
                  ) : (
                    <span>Cần thu {formatMoney(target)}đ</span>
                  )
                }
              />
              {!fx && (
                <div className="grid grid-cols-5 gap-2" data-enter="pay">
                  {cashSuggestions(target).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setEntry(v)}
                      className={cn(
                        "num h-11 rounded-[11px] border px-1 text-[15px] font-semibold",
                        shown === v
                          ? "border-brand-700 bg-brand-50 text-brand-800"
                          : "border-line-2 bg-white hover:bg-sunk",
                      )}
                    >
                      {formatMoney(v)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {kind === "BANK" ? (
            <div className="flex flex-col gap-3">
              <AmountBox
                label={pick ? `Người ${pick} chuyển` : "Số tiền chuyển khoản"}
                value={amount}
                sub={<span>Nội dung: {transferContent(o.code)}</span>}
              />
              {bank ? (
                <div className="flex items-center gap-4 rounded-[16px] border border-line bg-white p-3">
                  <div className="flex h-[200px] w-[200px] shrink-0 items-center justify-center rounded-[12px] bg-white">
                    {qrImg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qrImg}
                        alt="Mã VietQR chuyển khoản"
                        className="h-full w-full"
                        data-testid="ma-vietqr"
                      />
                    ) : (
                      <span className="px-3 text-center text-xs text-subtle">
                        {qrData ? "Đang tạo mã…" : "Nhập số tiền hợp lệ để tạo mã"}
                      </span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col gap-1 text-sm">
                    <span className="text-xs font-semibold text-subtle uppercase">
                      Tài khoản nhận
                    </span>
                    <span className="font-semibold">{bank.bankName}</span>
                    <span className="num text-[17px] font-bold">{bank.accountNo}</span>
                    <span className="text-ink-2">{bank.accountName}</span>
                    <span className="mt-2 text-xs text-subtle">
                      Khách quét bằng app ngân hàng bất kỳ, số tiền và nội dung đã điền sẵn.
                    </span>
                  </div>
                </div>
              ) : (
                <p className="rounded-[12px] bg-warn-100 px-3.5 py-2.5 text-[13px] text-warn-900">
                  Chưa cài tài khoản nhận chuyển khoản nên chưa hiện được mã QR. Chủ quán vào Quản
                  lý → Cài đặt chung → Thanh toán để thêm. Vẫn ghi nhận được khi khách chuyển theo
                  cách khác.
                </p>
              )}
              <Checkbox
                checked={confirmed}
                onChange={setConfirmed}
                label={
                  <span className="font-semibold">Tôi đã thấy tiền về tài khoản của quán</span>
                }
              />
            </div>
          ) : null}

          {kind === "CARD" && method ? (
            <div className="flex flex-col gap-3">
              <AmountBox
                label={pick ? `Người ${pick} quẹt thẻ` : "Số tiền quẹt thẻ"}
                value={amount}
              />
              {method.terminals.length ? (
                <ChoiceRow label="Máy POS">
                  {method.terminals.map((x) => (
                    <Choice key={x} on={terminal === x} onClick={() => setTerminal(x)}>
                      {x}
                    </Choice>
                  ))}
                </ChoiceRow>
              ) : null}
              <ChoiceRow label="Loại thẻ">
                {CARD_TYPES.map((x) => (
                  <Choice key={x} on={cardType === x} onClick={() => setCardType(x)}>
                    {x}
                  </Choice>
                ))}
              </ChoiceRow>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Mã chuẩn chi" required hint="In trên phiếu máy POS">
                  <Input
                    value={approvalCode}
                    onChange={(e) =>
                      setApprovalCode(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 12))
                    }
                    className="num uppercase"
                    data-enter="pay"
                  />
                </Field>
                <Field label="4 số cuối thẻ" hint="Không bắt buộc. Không nhập số thẻ đầy đủ">
                  <Input
                    inputMode="numeric"
                    value={last4}
                    onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    className="num"
                    data-enter="pay"
                  />
                </Field>
              </div>
              <Checkbox
                checked={confirmed}
                onChange={setConfirmed}
                label={
                  <span className="font-semibold">Máy POS đã in phiếu giao dịch thành công</span>
                }
              />
              <p className="text-xs text-subtle">
                Thẻ bị từ chối thì không ghi nhận gì, đơn vẫn còn phải thu. Thử lại, đổi thẻ khác
                hoặc chuyển khoản.
              </p>
            </div>
          ) : null}

          {kind === "APP" ? (
            <div className="flex flex-col gap-3">
              <AmountBox label={`Khách trả qua ${o.channelName}`} value={amount} />
              <p className="text-[13px] leading-relaxed text-subtle">
                Mã đơn <b className="text-ink">{o.appOrderCode}</b>. Khoản này không vào két, nằm ở
                phần phải nhận từ app cho tới khi quản lý đánh dấu đã nhận. Tài xế trả tiền tại quầy
                thì chọn Tiền mặt hoặc Chuyển khoản.
              </p>
            </div>
          ) : null}

          {!fx && (kind === "CASH" || !pick) ? (
            <Keypad
              onDigits={typeDigits}
              onBack={() => setEntry((v) => Math.floor((v ?? shown) / 10))}
              onClear={() => setEntry(0)}
              onAdd={(n) => setEntry((v) => (v ?? shown) + n)}
            />
          ) : null}

          <div className="mt-auto flex flex-col gap-1.5 pt-1">
            {remaining <= 0 ? (
              <Button
                variant="primary"
                size="xl"
                onClick={() => void completeZero()}
                loading={busy}
              >
                Hoàn tất{print ? " và in hóa đơn" : ""} (Enter)
              </Button>
            ) : (
              <Button
                variant="primary"
                size="xl"
                onClick={() => void collect()}
                disabled={!!blocked}
                loading={busy}
                data-testid="nut-thu-tien"
              >
                {primaryLabel} (Enter)
              </Button>
            )}
            {blocked && remaining > 0 ? (
              <span className="text-center text-[13px] text-subtle">{blocked}</span>
            ) : null}
          </div>
        </section>

        {/* Cột 3: các khoản đã thu */}
        <section className="thin-scroll flex min-h-0 flex-col gap-3 overflow-y-auto border-line bg-white px-5 py-4 lg:border-l">
          <h2 className="text-[13px] font-bold tracking-wide text-subtle uppercase">Thu tiền</h2>
          <div className="flex flex-col gap-2" data-testid="cac-khoan-thu">
            {o.payments.length === 0 ? (
              <p className="rounded-[12px] bg-sunk px-3.5 py-3 text-sm text-subtle">
                Chưa thu khoản nào. Có thể trả bằng nhiều hình thức: thu từng phần, mỗi lần bấm ghi
                nhận là lưu ngay.
              </p>
            ) : (
              o.payments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-3 rounded-[12px] border border-line px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">
                      {p.label}
                      {p.splitIndex ? ` · người ${p.splitIndex}` : ""}
                    </div>
                    <div className="text-xs text-subtle">
                      {formatTime(p.at)}
                      {p.by ? ` · ${p.by}` : ""}
                      {p.change
                        ? ` · khách đưa ${formatMoney(p.received ?? 0)}, thừa ${formatMoney(p.change)}`
                        : ""}
                      {p.reference && p.kind !== "CASH" ? ` · ${p.reference}` : ""}
                    </div>
                  </div>
                  <span className="num font-semibold">{formatMoney(p.amount)}</span>
                  <button
                    type="button"
                    aria-label={`Hủy khoản ${p.label}`}
                    onClick={() => setSub({ void: p })}
                    className="flex h-8 w-8 items-center justify-center rounded-[9px] text-subtle hover:bg-danger-50 hover:text-danger-700"
                  >
                    <X size={15} />
                  </button>
                </div>
              ))
            )}
          </div>
          <dl className="flex flex-col gap-1 border-t border-line-soft pt-3 text-sm">
            <Line label="Khách cần trả" value={formatMoney(total)} />
            <Line label="Đã thu" value={formatMoney(paid)} />
            {pendingDeposit > 0 && (
              <Line label="Tiền cọc chờ trừ" value={formatMoney(pendingDeposit)} />
            )}
          </dl>
          <div
            className={cn(
              "flex items-end justify-between rounded-[14px] px-4 py-3",
              remaining > 0 ? "bg-gold-50" : "bg-brand-50",
            )}
          >
            <span className="text-[15px] font-semibold">
              {pendingDeposit ? "Còn lại sau cọc" : remaining > 0 ? "Còn phải thu" : "Đã thu đủ"}
            </span>
            <span
              className={cn(
                "num text-[26px] leading-none font-bold",
                remaining > 0 ? "text-gold-900" : "text-brand-700",
              )}
              data-testid="con-phai-thu"
            >
              {formatMoney(due)}đ
            </span>
          </div>
          <div className="mt-1 flex flex-col gap-2.5">
            <Checkbox
              checked={print}
              onChange={setPrint}
              label="In hóa đơn khi thu đủ"
              disabled={!receiptPrinter}
            />
            <Checkbox
              checked={drawer}
              onChange={setDrawer}
              label="Mở két khi có tiền mặt"
              disabled={!receiptPrinter}
            />
            {!receiptPrinter ? (
              <p className="text-xs text-warn-900">
                Chưa có máy in hóa đơn. Chủ quán vào Quản lý → Máy in, chọn một máy dùng để in hóa
                đơn.
              </p>
            ) : (
              <p className="text-xs text-subtle">Máy in hóa đơn: {receiptPrinter.name}</p>
            )}
          </div>
          <p className="mt-auto text-xs text-faint">
            Enter: ghi nhận · Esc: quay lại đơn · gõ số để nhập tiền
          </p>
        </section>
      </div>

      {sub === "wallet" && <Wallet order={o} onPay={crmPay} close={() => setSub(null)} />}
      {sub === "deals" && <Deals order={o} close={() => setSub(null)} />}
      {sub === "customer" ? <CustomerDialog onClose={() => setSub(null)} /> : null}
      {sub === "discount" ? <OrderDiscountDialog onClose={() => setSub(null)} /> : null}
      {sub === "split" ? (
        <SplitEvenDialog
          base={Math.max(0, splitBase)}
          guests={o.guestCount}
          current={count}
          locked={splitPaid.length > 0}
          onPick={(n) => {
            setSplitCount(n);
            setSplitPick(null);
            setEntry(null);
          }}
          onClose={() => setSub(null)}
        />
      ) : null}
      {sub && typeof sub === "object" ? (
        <VoidPaymentDialog payment={sub.void} onClose={() => setSub(null)} />
      ) : null}
    </Overlay>
  );
}

/**
 * Màn phủ toàn bộ. Mở lên thì chuyển tiêu điểm vào màn này, để Enter, phím cách không bấm nhầm
 * nút của màn gọi món phía sau (ví dụ thêm lại món vừa chạm).
 */
function Overlay({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Thanh toán"
      className="fixed inset-0 z-[60] flex flex-col bg-page outline-none"
      data-testid="man-thanh-toan"
      data-pay-root=""
    >
      {children}
    </div>
  );
}

function DoneView({
  done,
  where,
  onReprint,
  onFinish,
}: {
  done: Done;
  where: string;
  onReprint: () => void;
  onFinish: () => void;
}) {
  const o = done.order;
  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
      <div
        className="flex w-full max-w-[520px] flex-col gap-4 rounded-[22px] bg-white p-6 shadow-pop"
        data-testid="da-thu-du"
      >
        <div className="flex items-center gap-3">
          <CheckCircle2 size={34} className="text-brand-700" />
          <div>
            <h2 className="text-[20px] font-bold">Đã thu đủ {formatMoney(o.totals.total)}đ</h2>
            <p className="text-sm text-subtle">
              {where} · {o.code} · đơn đã hoàn tất{o.tables.length ? ", bàn đã trống" : ""}
            </p>
          </div>
        </div>
        {done.change > 0 ? (
          <div className="flex items-end justify-between rounded-[16px] bg-gold-50 px-5 py-4">
            <span className="text-[16px] font-semibold text-gold-900">Tiền thừa trả khách</span>
            <span className="num text-[36px] leading-none font-bold text-gold-900">
              {formatMoney(done.change)}đ
            </span>
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5 text-sm">
          {o.payments.map((p) => (
            <div key={p.id} className="flex justify-between">
              <span>{p.label}</span>
              <span className="num font-semibold">{formatMoney(p.amount)}</span>
            </div>
          ))}
          {o.invoice?.company ? (
            <div className="mt-1 text-xs text-subtle">
              Hóa đơn công ty: {o.invoice.company} · MST {o.invoice.taxCode} · chờ gửi
            </div>
          ) : (
            <div className="mt-1 text-xs text-subtle">Hóa đơn điện tử: chờ gửi</div>
          )}
        </div>
        {done.printError ? (
          <p className="rounded-[12px] bg-danger-50 px-3.5 py-2.5 text-[13px] text-danger-700">
            Chưa in được hóa đơn: {done.printError}
          </p>
        ) : null}
        <div className="grid grid-cols-[1fr_1.4fr] gap-2.5">
          <Button size="lg" onClick={onReprint}>
            <Printer size={16} /> In lại hóa đơn
          </Button>
          <Button size="lg" variant="primary" onClick={onFinish} data-autofocus>
            Xong · về sơ đồ bàn (Enter)
          </Button>
        </div>
      </div>
    </div>
  );
}

function AmountBox({ label, value, sub }: { label: string; value: number; sub?: ReactNode }) {
  return (
    <div className="rounded-[16px] border border-line bg-white px-4 py-3">
      <div className="text-[13px] font-semibold text-subtle">{label}</div>
      <div className="num text-[40px] leading-tight font-bold" data-testid="so-tien-nhap">
        {formatMoney(value)}
        <span className="text-[22px] text-subtle">đ</span>
      </div>
      {sub ? <div className="text-sm text-ink-2">{sub}</div> : null}
    </div>
  );
}

function Keypad({
  onDigits,
  onBack,
  onClear,
  onAdd,
}: {
  onDigits: (d: string) => void;
  onBack: () => void;
  onClear: () => void;
  onAdd: (n: number) => void;
}) {
  const key =
    "num flex h-[52px] items-center justify-center rounded-[12px] border border-line-2 bg-white text-[20px] font-semibold hover:bg-sunk active:bg-sunk-2";
  return (
    <div className="grid grid-cols-4 gap-2" aria-label="Bàn phím số" data-enter="pay">
      {["1", "2", "3"].map((d) => (
        <button key={d} type="button" className={key} onClick={() => onDigits(d)}>
          {d}
        </button>
      ))}
      <button type="button" className={key} onClick={onBack} aria-label="Xóa một số">
        <Delete size={20} />
      </button>
      {["4", "5", "6"].map((d) => (
        <button key={d} type="button" className={key} onClick={() => onDigits(d)}>
          {d}
        </button>
      ))}
      <button type="button" className={cn(key, "text-[16px]")} onClick={onClear}>
        C
      </button>
      {["7", "8", "9"].map((d) => (
        <button key={d} type="button" className={key} onClick={() => onDigits(d)}>
          {d}
        </button>
      ))}
      <button type="button" className={cn(key, "text-[15px]")} onClick={() => onAdd(50000)}>
        +50k
      </button>
      <button type="button" className={key} onClick={() => onDigits("000")}>
        000
      </button>
      <button type="button" className={key} onClick={() => onDigits("0")}>
        0
      </button>
      <button type="button" className={key} onClick={() => onDigits("00")}>
        00
      </button>
      <button type="button" className={cn(key, "text-[15px]")} onClick={() => onAdd(100000)}>
        +100k
      </button>
    </div>
  );
}

function Line({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", danger && "text-danger-700")}>
      <dt className="min-w-0 truncate">{label}</dt>
      <dd className="num shrink-0">{value}</dd>
    </div>
  );
}

function SideButton({
  icon,
  children,
  onClick,
  active,
  disabled,
  title,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "flex h-11 items-center justify-center gap-1.5 rounded-[12px] border text-[13px] font-semibold disabled:text-ghost",
        active
          ? "border-brand-600 bg-brand-50 text-brand-800"
          : "border-line-2 bg-white hover:bg-sunk",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function ChoiceRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-ink-2">{label}</span>
      <div className="flex flex-wrap gap-2" data-enter="pay">
        {children}
      </div>
    </div>
  );
}

function Choice({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "h-10 rounded-[10px] border px-3.5 text-[14px] font-semibold",
        on ? "border-brand-700 bg-brand-700 text-white" : "border-line-2 bg-white hover:bg-sunk",
      )}
    >
      {children}
    </button>
  );
}
