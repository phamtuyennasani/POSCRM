"use client";
import { converted, minorUnits } from "@/modules/extensions/currency";

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { useModalFocus } from "@/components/ui/dialog";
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
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useServerEvents } from "@/lib/client/events";
import { useApi } from "@/lib/client/use-api";
import { openSlip, printed } from "@/lib/client/print-slip";
import type { BrowserSlip, PrintOutcome } from "@/modules/printing/document";
import { newKey } from "@/lib/client/key";
import { formatMoney, formatQty, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { awayOrderName } from "@/modules/orders/label";
import { taxRateLabel } from "@/modules/orders/pricing";
import { adjustmentText } from "@/modules/orders/adjustment-text";
import { CARD_TYPES } from "@/modules/payments/labels";
import { splitShares } from "@/modules/payments/split";
import { buildVietQr } from "@/modules/payments/vietqr";
import { transferMemo } from "@/modules/payments/memo";
import type { CreditView, OrderTransfer } from "@/modules/guest/desk";
import { TaxBlock } from "./tax-block";
import { OrderDiscountDialog } from "./discount-dialogs";
import { CustomerDialog, SplitEvenDialog, VoidPaymentDialog } from "./payment-dialogs";
import { Wallet, Deals, type Credit } from "./crm-dialogs";
import { IncomingMoney } from "./incoming-money";
import { usePos } from "./pos-app";
import type { OrderView } from "./types";
import type { Buyer } from "@/modules/einvoice/buyer";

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
  slip?: BrowserSlip | null;
}

interface Done {
  order: OrderView;
  change: number;
  printError: string | null;
  credit?: boolean; // máy tự ghi thu khi tiền chuyển khoản về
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
  const {
    order,
    setup,
    me,
    printers,
    browserPrint,
    mutate,
    selectOrder,
    setDialog,
    printProvisional,
  } = usePos();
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
  const [invoiceEdit, editInvoice] = useState<{
    id: string;
    enabled: boolean;
    value: Buyer;
  } | null>(null);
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

  // Tiền chuyển khoản về trong lúc màn này đang mở (5.6.8): máy chủ tự ghi thu, đơn đóng lại ở phía máy chủ.
  // Đơn biến mất hoặc có tin tiền về thì hỏi lại; đúng là vừa tự thu thì hiện "Đã thu đủ".
  const [firstId] = useState(order?.id ?? null);
  const watchedId = orderId ?? firstId;
  const [arrived, setArrived] = useState<string | null>(null); // đơn vừa có tin thu đủ
  const [checked, setChecked] = useState<string | null>(null); // đơn đã hỏi và không phải tự thu
  useServerEvents(["credit.changed"], (e) => {
    const data = (e.data ?? {}) as { orderId?: string; completed?: boolean };
    if (data.completed && data.orderId === watchedId) setArrived(watchedId);
  });
  const gone = !!watchedId && !done && (order?.id !== watchedId || arrived === watchedId);
  const showCollected = useEffectEvent((view: OrderView) => {
    setDone({ order: view, change: 0, printError: null, credit: true });
    // Máy in của quán đã nhận lệnh từ máy chủ. In bằng trình duyệt thì chính màn này phải mở phiếu.
    if (browserPrint && print)
      void apiFetch<PrintOutcome>(`/api/orders/${view.id}/receipt`, { body: { first: true } })
        .then(openSlip)
        .catch((e) => toast.error("Chưa in được hóa đơn", errorMessage(e)));
  });
  useEffect(() => {
    if (!gone || !watchedId) return;
    let alive = true;
    void (async () => {
      try {
        const t = await apiFetch<OrderTransfer>(`/api/orders/${watchedId}/transfer`);
        if (alive && t.autoPaid) {
          const { order: view } = await apiFetch<{ order: OrderView }>(`/api/orders/${watchedId}`);
          if (alive) showCollected(view);
          return;
        }
      } catch {
        /* mạng chập chờn: hiện theo đơn đang có */
      }
      if (alive) setChecked(watchedId);
    })();
    return () => {
      alive = false;
    };
  }, [gone, watchedId]);
  const edit = invoiceEdit && invoiceEdit.id === o?.id ? invoiceEdit : null;
  const requested = o?.paymentRequest;
  const requestId = requested?.status === "PENDING" && !done ? requested.id : null;
  const ticketId = o?.id;
  useEffect(() => {
    if (!requestId || !ticketId) return;
    void apiFetch("/api/pos/payment-requests", {
      method: "POST",
      body: { action: "accept", orderId: ticketId, id: requestId },
      idempotencyKey: newKey("accept"),
    }).catch(() => toast.error("Không nhận được yêu cầu. Kiểm tra lại thông tin với phục vụ."));
  }, [requestId, ticketId]);
  const invoiceOn = edit?.enabled ?? (!!o?.buyerDraft || !!requested?.invoice);
  const buyer = edit?.value ??
    o?.buyerDraft ?? {
      taxCode: "",
      company: "",
      address: "",
      email: "",
      buyerName: "",
    };
  function setBuyer(value: Buyer) {
    if (o) editInvoice({ id: o.id, enabled: true, value });
  }
  // "App đối soát" chỉ dùng cho đơn từ app và đứng đầu ở đơn đó (2.7.2)
  const isApp = !!o?.appOrderCode;
  const methods = isApp
    ? [...setup.payment.methods].sort((a, b) => Number(b.kind === "APP") - Number(a.kind === "APP"))
    : setup.payment.methods.filter((m) => m.kind !== "APP");
  const kind: Kind =
    pickedKind ??
    (methods.find((m) => m.kind === requested?.method)?.kind as Kind | undefined) ??
    ((isApp
      ? methods[0]
      : (methods.find((m) => m.kind === setup.payment.defaultMethod) ?? methods[0])
    )?.kind as Kind | undefined) ??
    "CASH";
  const method = methods.find((m) => m.kind === kind) ?? null;
  const total = o?.totals.total ?? 0;
  const paid = o?.totals.paidTotal ?? 0;
  const remaining = o?.depositInfo.due ?? 0;
  const payments = o?.payments.filter((p) => p.kind !== "DEPOSIT") ?? [];

  // Chia đều (1B.3.7): đọc lại từ các khoản đã thu để mở lại màn vẫn đúng người đã trả
  const splitPaid = o?.payments.filter((p) => p.splitCount) ?? [];
  const count = splitPaid[0]?.splitCount ?? splitCount;
  const splitBase = remaining + splitPaid.reduce((s, p) => s + p.amount, 0);
  const shares = count ? splitShares(Math.max(0, splitBase), count) : [];
  const paidIdx = new Set(splitPaid.map((p) => p.splitIndex));
  const firstUnpaid = shares.findIndex((_, i) => !paidIdx.has(i + 1)) + 1 || null;
  const pick = count ? (splitPick && !paidIdx.has(splitPick) ? splitPick : firstUnpaid) : null;
  const target = pick ? Math.min(shares[pick - 1] ?? 0, remaining) : remaining;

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

  // Tài khoản nhận và các khoản tiền đã về của đơn này. Chủ quán bật tắt cổng báo tiền thì mã QR đổi theo ngay.
  const { data: fetched, reload: reloadTransfer } = useApi<OrderTransfer>(
    o && !done ? `/api/orders/${o.id}/transfer` : null,
    ["credit.changed", "payment.setup"],
  );
  const live = fetched && fetched.orderId === o?.id ? fetched : null;
  const bankMethod = methods.find((m) => m.kind === "BANK");
  const credits = live && bankMethod && !isApp ? live.credits : [];
  const bank = kind === "BANK" ? ((live ? live.target?.bank : method?.bank) ?? null) : null;
  const memo = transferMemo(
    live ? (live.target?.prefix ?? "") : setup.payment.transferPrefix,
    o?.code ?? "",
  );
  const qrData =
    bank && amount > 0 && amount <= remaining && o
      ? buildVietQr({ bin: bank.bankBin, accountNo: bank.accountNo, amount, content: memo })
      : null;
  // Còn món chưa gửi bếp thì máy chủ không tự đóng đơn, chờ thu ngân xem lại
  const hasDraft = !!o?.items.some((i) => i.status === "DRAFT" || i.status === "PENDING_CONFIRM");
  // Đang nhập hóa đơn công ty: báo máy chủ khoan tự đóng đơn, để hóa đơn không ra sai người mua
  const holdId = live?.target?.auto && invoiceOn && !done ? (o?.id ?? null) : null;
  useEffect(() => {
    if (!holdId) return;
    const send = (hold: boolean) =>
      void apiFetch(`/api/orders/${holdId}/transfer`, { body: { hold } }).catch(() => {});
    send(true);
    const timer = setInterval(() => send(true), 40_000);
    return () => {
      clearInterval(timer);
      send(false);
    };
  }, [holdId]);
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
    editInvoice(null);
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
      if (r.found) {
        editInvoice((current) => {
          if (!o || (current && (current.id !== o.id || !current.enabled))) return current;
          const value = current?.value ?? o.buyerDraft;
          if (!value || value.taxCode !== buyer.taxCode) return current;
          return {
            id: o.id,
            enabled: true,
            value: { ...value, company: r.name, address: r.address },
          };
        });
      } else toast.error(r.message);
    } catch {
      toast.error("Không tra cứu được, nhập tay");
    } finally {
      setLookingUp(false);
    }
  }

  const buyerFields = invoiceOn
    ? { buyer }
    : { clearBuyerDraft: !!o?.buyerDraft && edit?.enabled === false };

  /** Thu đủ: lấy lại đơn đã hoàn tất để hiện màn "Đã thu đủ" (đơn không còn trong danh sách đang mở). */
  async function finishWith(r: PayResult, cur: OrderView) {
    let view = cur;
    try {
      view = (await apiFetch<{ order: OrderView }>(`/api/orders/${cur.id}`)).order;
    } catch {
      /* mạng chập chờn: hiện theo đơn đang có */
    }
    setDone({ order: view, change: r.change, printError: r.printError });
    openSlip(r);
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
        body: { version: cur.version, amount, crm, ...buyerFields, print, openDrawer: false },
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
  /** Gửi một khoản thu; thu đủ thì hiện màn "Đã thu đủ". */
  async function submit(body: Record<string, unknown>, label: string, amount: number) {
    setBusy(true);
    const r = await mutate(async (cur) => {
      const res = await apiFetch<PayResult>(`/api/orders/${cur.id}/payments`, {
        body: { ...body, version: cur.version },
        idempotencyKey: newKey("pay"),
      });
      if (res.completed) await finishWith(res, cur);
      return res;
    });
    setBusy(false);
    reloadTransfer();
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

  async function collect() {
    if (blocked || busy || !method || !o) return;
    const body = {
      methodId: method.id,
      amount,
      // Tiền đã về đúng số này thì ghi thu luôn khoản đó, khỏi để lại trong danh sách chờ
      creditId:
        kind === "BANK" ? credits.find((c) => c.amount === amount && !c.linkable)?.id : undefined,
      foreign: fx ? { code: fx.code, rateId: fx.rateId, minor } : undefined,
      received: kind === "CASH" && !fx ? Math.max(shown, amount) : null,
      cardType: kind === "CARD" ? cardType : null,
      approvalCode: kind === "CARD" ? approvalCode.trim() : null,
      cardLast4: kind === "CARD" ? last4 || null : null,
      terminal: kind === "CARD" ? terminal || null : null,
      split: pick && count ? { index: pick, count } : null,
      ...buyerFields,
      print,
      openDrawer: drawer,
    };
    await submit(body, kind === "CARD" ? "thẻ" : method.name.toLowerCase(), amount);
  }

  /** Ghi thu một khoản chuyển khoản đã về mà máy chưa tự ghi được: thiếu, thừa, hoặc quán tắt tự ghi. */
  async function collectCredit(c: CreditView) {
    if (busy || !o || !bankMethod) return;
    if (invoiceOn && !buyerOk) return toast.error("Thông tin hóa đơn công ty chưa đủ");
    const sum = Math.min(c.amount, remaining);
    await submit(
      {
        methodId: bankMethod.id,
        creditId: c.id,
        amount: sum,
        split: pick && count && sum === target ? { index: pick, count } : null,
        ...buyerFields,
        print,
        openDrawer: drawer,
      },
      bankMethod.name.toLowerCase(),
      sum,
    );
  }

  async function linkCredit(c: CreditView) {
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch("/api/guest-desk", {
        body: { op: "creditLink", id: c.id },
        idempotencyKey: newKey("link"),
      });
      toast.success("Đã đối chiếu với khoản đã thu");
    } catch (e) {
      toast.error("Chưa lưu", errorMessage(e));
    }
    setBusy(false);
    reloadTransfer();
  }

  async function completeZero() {
    if (busy || !o) return;
    if (invoiceOn && !buyerOk) return toast.error("Thông tin hóa đơn công ty chưa đủ");
    setBusy(true);
    await mutate(async (cur) => {
      const res = await apiFetch<PayResult>(`/api/orders/${cur.id}/complete`, {
        body: { version: cur.version, ...buyerFields, print, openDrawer: drawer },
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
      const r = await apiFetch<PrintOutcome>(`/api/orders/${done.order.id}/receipt`, {
        body: {},
      });
      printed(r, "Đã gửi in lại hóa đơn");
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
      if (sub || document.querySelector('[aria-modal="true"]:not([data-pay-root])')) return;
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
      if (typing || done || fx || remaining <= 0) return;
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

  if (!o && ((loading && !slow) || (gone && checked !== watchedId))) {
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
    <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-3 border-b border-line bg-white px-4 py-2 lg:px-6">
      {!done ? (
        <button
          type="button"
          onClick={onClose}
          className="flex h-11 items-center gap-2 rounded-ctl border border-line-2 px-3 text-sm font-medium hover:bg-soft"
        >
          <ArrowLeft size={16} /> Quay lại đơn
        </button>
      ) : null}
      <h1 className="flex flex-wrap items-center gap-3 text-xl font-semibold">
        Thanh toán <span className="table-ticket bg-brand-700 text-base text-white">{where}</span>
      </h1>
      <span className="text-sm text-subtle">
        {o.code} · {o.guestCount} khách · mở lúc {formatTime(o.openedAt)}
        {o.staff ? ` · ${o.staff}` : ""}
      </span>
      <span className="ml-auto text-sm font-medium text-ink-2">Thu ngân: {me.name}</span>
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
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(288px,1fr)_minmax(396px,1.34fr)_minmax(272px,0.93fr)] lg:gap-4 lg:overflow-hidden lg:p-4 xl:gap-5 xl:p-5 lg:short:py-3">
        {/* Cột 1: hóa đơn */}
        <section className="thin-scroll flex min-w-0 flex-col gap-4 border-line bg-white p-4 lg:min-h-0 lg:overflow-y-auto lg:rounded-card lg:border lg:shadow-lift xl:p-5">
          <h2 className="flex items-center justify-between text-base font-semibold">
            Chi tiết đơn <span className="num text-xs font-medium text-subtle">{o.code}</span>
          </h2>
          <div className="-mt-2 flex flex-col divide-y divide-line-soft" data-testid="tt-mon">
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
            <div className="flex flex-wrap items-baseline justify-between gap-1 border-t border-dashed border-line-strong pt-3">
              <span className="text-sm font-medium">
                {o.depositInfo.received ? "Tổng hóa đơn" : "Khách cần trả"}
              </span>
              <span
                className="num text-2xl leading-tight font-semibold text-ink"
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
                disabled={remaining <= 0}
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
              <Button variant="soft" disabled={remaining <= 0} onClick={() => setSub("wallet")}>
                {setup.wallet.debt || setup.wallet.prepaid
                  ? ["Điểm", setup.wallet.prepaid && "thẻ trả trước", setup.wallet.debt && "ghi nợ"]
                      .filter(Boolean)
                      .join(", ")
                  : "Dùng điểm"}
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
                if (v && !buyer.taxCode && o.customer?.taxCode)
                  setBuyer({
                    company: o.customer.company,
                    taxCode: o.customer.taxCode,
                    address: o.customer.address,
                    email: o.customer.email,
                    buyerName: o.customer.name,
                  });
                else editInvoice({ id: o.id, enabled: v, value: buyer });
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
        <section className="flex min-w-0 flex-col gap-3 p-4 lg:min-h-0 lg:p-0 lg:short:gap-2">
          {remaining <= 0 ? (
            <div className="my-auto flex flex-col items-center gap-3 rounded-[16px] border border-brand-200 bg-brand-50 px-5 py-7 text-center">
              <CheckCircle2 size={32} className="text-brand-700" />
              <h2 className="text-lg font-bold text-brand-800">
                {o.depositInfo.received ? "Tiền cọc đã đủ thanh toán" : "Không cần thu thêm"}
              </h2>
              {o.depositInfo.excess > 0 && (
                <p className="text-base font-semibold text-gold-900">
                  Hoàn cọc thừa cho khách {formatMoney(o.depositInfo.excess)}đ
                </p>
              )}
            </div>
          ) : (
            <div className="thin-scroll flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:short:gap-2">
              <IncomingMoney
                credits={credits}
                remaining={remaining}
                busy={busy}
                onCollect={(c) => void collectCredit(c)}
                onLink={(c) => void linkCredit(c)}
              />
              <div
                role="tablist"
                aria-label="Hình thức thanh toán"
                data-enter="pay"
                className="grid shrink-0 divide-x divide-line overflow-hidden rounded-ctl border border-line-2 bg-white"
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
                        "flex min-h-11 min-w-0 flex-wrap items-center justify-center gap-x-1.5 gap-y-1 px-1 py-2 text-center text-[13px] leading-tight font-semibold wrap-anywhere focus-visible:-outline-offset-3 xl:gap-x-2 xl:text-sm",
                        on
                          ? "bg-brand-50 text-brand-800 shadow-[inset_0_-3px_var(--color-brand-700)]"
                          : "text-ink-2 hover:bg-soft",
                      )}
                    >
                      <Icon size={18} aria-hidden />
                      <span>{m.name}</span>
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
                        <span className="flex flex-col gap-1">
                          Tiền thừa trả khách{" "}
                          <b
                            className="num text-2xl leading-tight font-semibold text-brand-800 xl:text-3xl"
                            data-testid="tien-thua"
                          >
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
                    <div className="flex flex-wrap gap-1 xl:gap-2" data-enter="pay">
                      {cashSuggestions(target).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setEntry(v)}
                          className={cn(
                            "num min-h-11 min-w-max flex-[1_0_4rem] rounded-ctl border px-1 text-xs font-semibold xl:text-sm",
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
                <div className="flex shrink-0 flex-col divide-y divide-line rounded-card border border-line bg-white px-3 xl:px-4">
                  <AmountBox
                    label={pick ? `Người ${pick} chuyển` : "Số tiền chuyển khoản"}
                    value={amount}
                  />
                  {bank ? (
                    <div className="flex items-center gap-3 py-2 xl:gap-4">
                      <div className="flex aspect-square w-[44%] max-w-[min(22dvh,184px)] shrink-0 items-center justify-center bg-white">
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
                      <div className="flex min-w-0 flex-col gap-1 text-sm wrap-anywhere">
                        <span className="text-xs font-medium text-subtle">Tài khoản nhận</span>
                        <span className="font-semibold">{bank.bankName}</span>
                        <span className="num text-[17px] font-bold">{bank.accountNo}</span>
                        <span className="text-ink-2">{bank.accountName}</span>
                        <span className="mt-1 text-xs font-medium text-subtle">
                          Nội dung chuyển khoản
                        </span>
                        <span className="num font-semibold" data-testid="noi-dung-ck">
                          {memo}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 py-3 text-sm">
                      <p>
                        Nội dung chuyển khoản <b className="num">{memo}</b>
                      </p>
                      <p className="text-[13px] text-warn-900">
                        Chưa có tài khoản để tạo mã QR. Chủ quán có thể thêm tài khoản ở Quản lý →
                        Cài đặt chung → Thanh toán.
                      </p>
                    </div>
                  )}
                  {live?.target?.watched && !credits.length ? (
                    <p
                      className="flex items-center gap-2 py-2.5 text-[13px] text-brand-800"
                      data-testid="cho-tien-ve"
                    >
                      <Spinner />
                      <span>
                        <b>Đang chờ tiền về.</b>{" "}
                        {amount < remaining
                          ? "Khoản chuyển một phần sẽ hiện ở đây để bạn bấm ghi thu."
                          : !live.target.auto
                            ? "Màn này tự báo khi nhận được, rồi bạn bấm ghi thu."
                            : invoiceOn
                              ? "Đang nhập hóa đơn công ty nên tiền về sẽ chờ bạn bấm ghi thu."
                              : hasDraft
                                ? "Còn món chưa gửi bếp nên tiền về sẽ chờ bạn bấm ghi thu."
                                : "Nhận đủ thì đơn tự hoàn tất, không cần bấm gì."}
                      </span>
                    </p>
                  ) : null}
                  <Checkbox
                    checked={confirmed}
                    className="min-h-11 py-2"
                    onChange={setConfirmed}
                    label={
                      <span className="font-semibold">Tôi đã thấy tiền về tài khoản của quán</span>
                    }
                  />
                </div>
              ) : null}

              {kind === "CARD" && method ? (
                <div className="flex shrink-0 flex-col divide-y divide-line rounded-card border border-line bg-white px-3 xl:px-4">
                  <AmountBox
                    label={pick ? `Người ${pick} quẹt thẻ` : "Số tiền quẹt thẻ"}
                    value={amount}
                  />
                  <div className="flex flex-col gap-2 py-2">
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
                      <Field
                        className="gap-1"
                        label="Mã chuẩn chi"
                        required
                        hint="Trên phiếu máy POS"
                      >
                        <Input
                          value={approvalCode}
                          onChange={(e) =>
                            setApprovalCode(
                              e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 12),
                            )
                          }
                          className="num uppercase"
                          data-enter="pay"
                        />
                      </Field>
                      <Field
                        className="gap-1"
                        label="4 số cuối thẻ (tùy chọn)"
                        hint="Không nhập cả số thẻ"
                      >
                        <Input
                          inputMode="numeric"
                          value={last4}
                          onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                          className="num"
                          data-enter="pay"
                        />
                      </Field>
                    </div>
                  </div>
                  <Checkbox
                    checked={confirmed}
                    className="min-h-11 py-2"
                    onChange={setConfirmed}
                    label={
                      <span className="font-semibold">
                        Máy POS đã in phiếu giao dịch thành công
                      </span>
                    }
                  />
                </div>
              ) : null}

              {kind === "APP" ? (
                <div className="flex flex-col gap-3">
                  <AmountBox label={`Khách trả qua ${o.channelName}`} value={amount} />
                  <p className="text-[13px] leading-relaxed text-subtle">
                    Mã đơn <b className="text-ink">{o.appOrderCode}</b>. Khoản này không vào két,
                    nằm ở phần phải nhận từ app cho tới khi quản lý đánh dấu đã nhận. Tài xế trả
                    tiền tại quầy thì chọn Tiền mặt hoặc Chuyển khoản.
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
            </div>
          )}
          {/* Giữ thao tác thu tiền ngoài vùng cuộn của phương thức và bàn phím. */}
          <div className="mt-auto flex shrink-0 flex-col [&>button]:h-auto [&>button]:min-h-14 [&>button]:px-3 [&>button]:py-1 [&>button]:whitespace-normal">
            {remaining <= 0 ? (
              <Button
                variant="primary"
                size="xl"
                data-testid="nut-thu-tien"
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
                className="disabled:text-ink-2"
                loading={busy}
                data-testid="nut-thu-tien"
              >
                <span className="flex flex-col gap-0.5">
                  <span>
                    {primaryLabel}
                    {!blocked && " (Enter)"}
                  </span>
                  {blocked && <span className="text-[13px] font-medium text-ink-2">{blocked}</span>}
                </span>
              </Button>
            )}
          </div>
        </section>

        {/* Cột 3: các khoản đã thu */}
        <section className="thin-scroll flex min-w-0 flex-col gap-4 border-line bg-white p-4 lg:min-h-0 lg:overflow-y-auto lg:rounded-card lg:border lg:shadow-lift xl:p-5">
          <h2 className="text-base font-semibold">Thu tiền</h2>
          <div className="flex flex-col gap-2" data-testid="cac-khoan-thu">
            {payments.length === 0 ? (
              o.depositInfo.received ? null : (
                <p className="text-[13px] leading-5 text-subtle">
                  Chưa có khoản thu. Khi khách trả nhiều lần, từng khoản được lưu ngay khi xác nhận.
                </p>
              )
            ) : (
              payments.map((p) => (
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
          <dl className="flex flex-col gap-3 border-t border-line pt-4 text-sm">
            <Line
              label={o.depositInfo.received ? "Tổng hóa đơn" : "Khách cần trả"}
              value={formatMoney(total) + "đ"}
            />
            {o.depositInfo.received > 0 && (
              <Line label="Đã đặt cọc" value={formatMoney(o.depositInfo.received) + "đ"} />
            )}
            {(!o.depositInfo.received || o.depositInfo.paidOther > 0) && (
              <Line
                label={o.depositInfo.received ? "Đã trả thêm" : "Đã thu"}
                value={formatMoney(o.depositInfo.paidOther) + "đ"}
              />
            )}
          </dl>
          <div
            className={cn(
              "flex flex-col gap-2 rounded-xl border border-brand-200 px-4 py-4 text-brand-800",
              remaining > 0 ? "bg-brand-50" : "bg-soft",
            )}
          >
            <span className="text-[15px] font-semibold">
              {o.depositInfo.received
                ? "Còn phải trả"
                : remaining > 0
                  ? "Còn phải thu"
                  : "Đã thu đủ"}
            </span>
            <span
              className={cn(
                "num text-[clamp(1.5rem,2.25vw,2rem)] leading-tight font-semibold",
                remaining > 0 ? "text-brand-800" : "text-brand-700",
              )}
              data-testid="con-phai-thu"
            >
              {formatMoney(remaining)}đ
            </span>
          </div>
          <div className="mt-1 flex flex-col gap-4 border-t border-line pt-4">
            <Checkbox
              checked={print}
              onChange={setPrint}
              label="In hóa đơn khi thu đủ"
              disabled={!browserPrint && !receiptPrinter}
            />
            {browserPrint ? null : (
              <Checkbox
                checked={drawer}
                onChange={setDrawer}
                label="Mở két khi có tiền mặt"
                disabled={!receiptPrinter}
              />
            )}
            {browserPrint ? (
              <p className="text-xs text-subtle">Hóa đơn in bằng hộp thoại của trình duyệt.</p>
            ) : !receiptPrinter ? (
              <p className="text-xs text-warn-900">
                Chưa có máy in hóa đơn. Chủ quán vào Quản lý → Máy in, chọn một máy dùng để in hóa
                đơn.
              </p>
            ) : (
              <p className="text-xs text-subtle">Máy in hóa đơn: {receiptPrinter.name}</p>
            )}
          </div>
          {kind === "CARD" && remaining > 0 && !confirmed && (
            <p className="text-[13px] text-subtle">
              Nếu máy báo từ chối, hãy thử thẻ khác hoặc đổi cách thanh toán. Đơn vẫn còn phải thu.
            </p>
          )}
          <p className="mt-auto text-xs text-faint">
            {remaining > 0
              ? "Enter: ghi nhận · Esc: quay lại đơn · gõ số để nhập tiền"
              : "Enter: hoàn tất · Esc: quay lại đơn"}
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
  const ref = useModalFocus(true);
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
    <div className="flex min-h-0 flex-1 items-center-safe justify-center overflow-y-auto p-3 sm:p-6">
      <div
        className="flex w-full max-w-[520px] flex-col gap-4 rounded-2xl bg-white p-4 shadow-pop sm:p-6"
        data-testid="da-thu-du"
      >
        <div className="flex items-center gap-3">
          <CheckCircle2 size={34} className="text-brand-700" />
          <div>
            <h2 className="text-[20px] font-bold">Đã thu đủ {formatMoney(o.totals.total)}đ</h2>
            <p className="text-sm text-subtle">
              {where} · {o.code} · đơn đã hoàn tất{o.tables.length ? ", bàn đã trống" : ""}
            </p>
            {done.credit ? (
              <p className="text-sm font-semibold text-brand-700" data-testid="tu-ghi-thu">
                Tiền chuyển khoản đã về, máy tự ghi thu
              </p>
            ) : null}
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
          {o.depositInfo.received > 0 && (
            <div className="flex justify-between">
              <span>Đã đặt cọc</span>
              <span className="num font-semibold">{formatMoney(o.depositInfo.received)}đ</span>
            </div>
          )}
          {o.depositInfo.excess > 0 && (
            <div className="flex justify-between rounded-[12px] bg-gold-50 px-3 py-2 font-semibold text-gold-900">
              <span>Hoàn cọc thừa cho khách</span>
              <span className="num">{formatMoney(o.depositInfo.excess)}đ</span>
            </div>
          )}
          {o.payments
            .filter((p) => p.kind !== "DEPOSIT")
            .map((p) => (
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
        <div className="grid gap-2.5 sm:grid-cols-[1fr_1.4fr]">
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
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-1",
        sub ? "rounded-card border border-line bg-white px-4 py-4 xl:px-5" : "py-1.5 xl:py-2",
      )}
    >
      <div
        className={cn(
          "flex min-w-0",
          sub ? "flex-col gap-1" : "w-full flex-wrap items-center justify-between gap-x-2",
        )}
      >
        <span className="text-[13px] font-semibold text-subtle">{label}</span>
        <div
          className={cn(
            "num leading-tight font-semibold wrap-anywhere",
            sub ? "text-3xl xl:text-4xl" : "text-2xl xl:text-3xl",
          )}
          data-testid="so-tien-nhap"
        >
          {formatMoney(value)}
          <span className="text-[0.7em]">đ</span>
        </div>
      </div>
      {sub ? (
        <div className="ml-auto min-w-0 text-right text-[13px] font-medium text-subtle wrap-anywhere">
          {sub}
        </div>
      ) : null}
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
    "num flex min-h-11 items-center justify-center rounded-ctl border border-line-2 bg-white text-xl font-medium shadow-xs hover:border-brand-200 hover:bg-brand-50 active:bg-brand-100 focus-visible:-outline-offset-3";
  return (
    <div
      className="grid grow grid-cols-4 auto-rows-fr gap-1.5 lg:max-h-[27rem] xl:gap-2"
      aria-label="Bàn phím số"
      data-enter="pay"
    >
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
        "flex min-h-11 items-center justify-center gap-2 rounded-ctl border px-2 py-1 text-[13px] leading-tight font-medium hover:text-brand-800 disabled:text-ghost",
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
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="w-15 text-[13px] font-semibold text-ink-2">{label}</span>
      <div className="flex flex-wrap gap-1 xl:gap-1.5" data-enter="pay">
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
        "min-h-10 max-w-full rounded-ctl border px-2 text-[13px] font-semibold wrap-anywhere xl:px-2.5 xl:text-sm",
        on
          ? "border-brand-700 bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-700"
          : "border-line-2 bg-white hover:bg-sunk",
      )}
    >
      {children}
    </button>
  );
}
