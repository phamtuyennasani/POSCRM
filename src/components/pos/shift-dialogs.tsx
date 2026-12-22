"use client";
import { ShiftDepositDetails } from "./shift-deposits";
import { minorUnits, foreignText } from "@/modules/extensions/currency";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  ListChecks,
  LogOut,
  Minus,
  Plus,
  Printer,
  Vault,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Chips } from "@/components/ui/chips";
import { MoneyInput } from "@/components/ui/money-input";
import { toast } from "@/components/ui/toast";
import { ApprovalCancelled, useApproval } from "@/components/auth/approval";
import { apiFetch, ApiError, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { openSlip, printed } from "@/lib/client/print-slip";
import type { BrowserSlip, PrintOutcome } from "@/modules/printing/document";
import { formatMoney, formatTime, formatSigned } from "@/lib/format";
import { cn } from "@/lib/cn";
import { P } from "@/modules/auth/permissions";
import {
  CASH_CATEGORIES,
  CASH_KIND_LABEL,
  DENOMINATIONS,
  DRAWER_REASONS,
  OTHER_CATEGORY,
  countTotal,
  type CashKind,
  type ShiftView,
} from "@/modules/shifts/shared";
import { usePos } from "./pos-app";

// Ca và thu chi trên màn thu ngân (1B.4, KE-HOACH 5.4): mở ca, phiếu thu chi, kết ca.

// ───────────────────────────── Thanh trên cùng, sơ đồ bàn ─────────────────────────────

/** Nút ca ở thanh trên cùng: chưa mở ca thì nhắc; đang mở thì mở menu phiếu thu chi, kết ca. */
export function ShiftChip() {
  const { shift, setDialog, can, browserPrint } = usePos();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const canPay = can(P.PAYMENT);

  if (!shift.open) {
    return (
      <button
        type="button"
        onClick={() => canPay && setDialog({ kind: "shift-open" })}
        disabled={!canPay}
        className="flex h-9 items-center gap-1.5 rounded-full bg-warn-100 px-3 text-[13px] font-semibold text-warn-900"
        data-testid="chua-mo-ca"
        title={canPay ? "Mở ca để thu tiền" : "Thu ngân chưa mở ca"}
      >
        <Clock size={15} /> Chưa mở ca
      </button>
    );
  }
  const item =
    "flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2.5 text-left text-sm font-semibold text-ink hover:bg-sunk";
  return (
    <div
      className="relative"
      ref={ref}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          setOpen(false);
          ref.current?.querySelector("button")?.focus();
        }
      }}
    >
      <button
        type="button"
        onClick={() => canPay && setOpen((v) => !v)}
        className="flex h-10 items-center gap-2 rounded-ctl bg-soft px-3 text-[13px] whitespace-nowrap text-ink-2 hover:bg-sunk"
        aria-expanded={open}
        data-testid="ca-dang-mo"
        title={`${shift.open.name} · ${shift.open.openedBy} mở lúc ${formatTime(shift.open.openedAt)}`}
      >
        <span className="h-2 w-2 rounded-full bg-brand-600" />
        <span className="font-semibold">{shift.open.name.split(" · ")[0]}</span>
        <span className="hidden max-w-40 truncate text-subtle 2xl:inline">
          · {shift.open.openedBy} mở {formatTime(shift.open.openedAt)}
        </span>
        {canPay ? <ChevronDown size={14} className="text-subtle" /> : null}
      </button>
      {open ? (
        <div className="pos-popover top-11 right-0 w-[250px] overflow-y-auto p-1.5">
          <div className="px-3 pt-1.5 pb-2 text-xs text-subtle">
            {shift.open.name} · {shift.open.openedBy} mở lúc {formatTime(shift.open.openedAt)}
          </div>
          <button
            type="button"
            className={item}
            onClick={() => (setOpen(false), setDialog({ kind: "cash-voucher" }))}
          >
            <ArrowUpRight size={16} /> Phiếu thu, phiếu chi
          </button>
          {can(P.DRAWER_OPEN) && !browserPrint ? (
            <button
              type="button"
              className={item}
              onClick={() => (setOpen(false), setDialog({ kind: "drawer" }))}
              data-testid="menu-mo-ket"
            >
              <Vault size={16} /> Mở két
            </button>
          ) : null}
          <button
            type="button"
            className={item}
            onClick={() => (setOpen(false), setDialog({ kind: "shift-close" }))}
            data-testid="mo-ket-ca"
          >
            <LogOut size={16} /> Kết ca
          </button>
          {can(P.REPORT) ? (
            <Link href="/quan-ly/hoa-don?tab=ca" className={item}>
              <ListChecks size={16} /> Danh sách ca
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Nhắc mở ca trên sơ đồ bàn: vẫn gọi món được, chỉ chưa thu tiền được. */
export function NoShiftBanner() {
  const { shift, setDialog, can } = usePos();
  if (shift.open || !can(P.PAYMENT)) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-warn-100 bg-warn-50 px-4 py-3 text-sm">
      <Clock size={18} className="text-warn-900" />
      <span className="min-w-0 flex-1">
        <b className="text-warn-900">Chưa mở ca.</b> Vẫn mở bàn và gọi món được. Mở ca để thu tiền.
      </span>
      <Button size="sm" variant="primary" onClick={() => setDialog({ kind: "shift-open" })}>
        Mở ca
      </Button>
    </div>
  );
}

// ───────────────────────────── Mở ca ─────────────────────────────

export function OpenShiftDialog({ then, onClose }: { then?: "payment"; onClose: () => void }) {
  const { shift, reloadShift, setDialog, openPayment } = usePos();
  const last = shift.last;
  const [amount, setAmount] = useState<number | null>(last?.openingCash ?? null);
  const [busy, setBusy] = useState(false);
  const key = useMemo(() => newKey("shift-open"), []);

  async function submit() {
    if (amount == null) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ shift: ShiftView; printError: string | null }>("/api/shifts", {
        body: { openingCash: amount },
        idempotencyKey: key,
      });
      toast.success(
        `Đã mở ${r.shift.name}`,
        `Tiền đầu ca ${formatMoney(amount)}đ. Mọi khoản thu từ giờ gắn với ca này.`,
      );
      if (r.printError) toast.info("Chưa mở được két", r.printError);
      await reloadShift();
      onClose();
      if (then === "payment") setTimeout(openPayment, 0);
    } catch (e) {
      toast.error("Chưa mở được ca", errorMessage(e));
      if (e instanceof ApiError && e.code === "CONFLICT") {
        await reloadShift();
        setDialog(null);
      }
    } finally {
      setBusy(false);
    }
  }

  const quick = [500_000, 1_000_000, 2_000_000, 3_000_000];
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="Mở ca"
      description="Đếm tiền lẻ trong két và nhập tiền đầu ca. Mọi khoản thu trong ca gắn với ca này."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Để sau
          </Button>
          <Button
            variant="primary"
            size="lg"
            loading={busy}
            disabled={amount == null}
            onClick={() => void submit()}
            data-testid="xac-nhan-mo-ca"
          >
            Mở ca và bắt đầu bán
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Tiền mặt đầu ca">
          <MoneyInput
            value={amount}
            onChange={setAmount}
            className="h-14 text-[26px] font-bold"
            data-autofocus
            onKeyDown={(e) => e.key === "Enter" && void submit()}
            aria-label="Tiền mặt đầu ca"
          />
        </Field>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {quick.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setAmount(v)}
              aria-pressed={amount === v}
              className={cn(
                "num h-11 rounded-[11px] border text-sm font-semibold",
                amount === v
                  ? "border-brand-700 bg-brand-50 text-brand-700"
                  : "border-line-2 bg-white hover:bg-sunk",
              )}
            >
              {formatMoney(v)}
            </button>
          ))}
          <button
            type="button"
            disabled={!last}
            onClick={() => last && setAmount(last.openingCash)}
            className="h-11 rounded-[11px] border border-line-2 bg-white text-[13px] font-semibold hover:bg-sunk disabled:text-ghost"
          >
            Như ca trước
          </button>
        </div>
        {last ? (
          <div className="flex justify-between rounded-[12px] bg-sunk px-3.5 py-2.5 text-[13px] text-subtle">
            <span>
              {last.name} kết lúc {formatTime(last.closedAt)} · {last.closedBy}
            </span>
            <span className="num">
              đầu ca {formatMoney(last.openingCash)}đ · chênh lệch{" "}
              <b className={cn(last.difference ? "text-danger-700" : "text-brand-700")}>
                {formatSigned(last.difference ?? 0)}đ
              </b>
            </span>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

// ───────────────────────────── Mở két ngoài giao dịch ─────────────────────────────

/** Mở két không gắn hóa đơn (2.10.3): chọn lý do; thu ngân cần PIN quản lý; hiện ở Dấu hiệu bất thường. */
export function DrawerDialog({ onClose }: { onClose: () => void }) {
  const { me } = usePos();
  const withApproval = useApproval();
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const reason = choice === OTHER_CATEGORY ? other.trim() : choice;

  async function open() {
    setBusy(true);
    try {
      await withApproval(
        { permission: P.DRAWER_OPEN, what: "mở két", userName: me.name },
        (approval) => apiFetch("/api/drawer", { body: { reason }, approval }),
      );
      toast.success("Đã mở két", reason);
      onClose();
    } catch (e) {
      if (!(e instanceof ApprovalCancelled)) toast.error("Chưa mở được két", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Mở két"
      description="Dùng khi không thu tiền, ví dụ đổi tiền lẻ. Mỗi lần mở đều ghi lại để chủ quán xem. Lấy tiền ra, bỏ tiền vào thì lập phiếu thu, phiếu chi."
      dismissable={!busy}
      footer={
        <>
          <Button size="lg" onClick={onClose} disabled={busy}>
            Thôi
          </Button>
          <Button
            size="lg"
            variant="primary"
            loading={busy}
            disabled={!reason}
            onClick={() => void open()}
            data-testid="xac-nhan-mo-ket"
          >
            Mở két
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Lý do" required group>
          <Chips
            value={choice}
            onChange={setChoice}
            items={[...DRAWER_REASONS, OTHER_CATEGORY].map((r) => ({ value: r, label: r }))}
          />
        </Field>
        {choice === OTHER_CATEGORY ? (
          <Input
            value={other}
            onChange={(e) => setOther(e.target.value)}
            maxLength={200}
            placeholder="Ghi lý do mở két"
            aria-label="Ghi lý do mở két"
            autoFocus
          />
        ) : null}
      </div>
    </Dialog>
  );
}

// ───────────────────────────── Phiếu thu, phiếu chi ─────────────────────────────

export function CashVoucherDialog({ onClose }: { onClose: () => void }) {
  const { shift, reloadShift, me } = usePos();
  const withApproval = useApproval();
  const [kind, setKind] = useState<CashKind>("OUT");
  const [category, setCategory] = useState<string>(CASH_CATEGORIES.OUT[0]);
  const [includeInProfit, setInclude] = useState(false);
  const [amount, setAmount] = useState<number | null>(null);
  const [person, setPerson] = useState("");
  const [note, setNote] = useState("");
  const [print, setPrint] = useState(true);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => newKey("cash"));
  const [voiding, setVoiding] = useState<{ id: string; reason: string } | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const vouchers = shift.detail?.summary.vouchers ?? [];

  useEffect(() => {
    void reloadShift();
  }, [reloadShift]);

  const switchKind = (k: CashKind) => {
    setKind(k);
    setCategory(CASH_CATEGORIES[k][0]);
    setInclude(false);
  };
  const needNote = category === OTHER_CATEGORY && !note.trim();
  const blocked =
    !amount || amount < 1000 ? "Nhập số tiền" : needNote ? "Loại Khác cần ghi chú" : null;

  async function save() {
    if (blocked) return;
    setBusy(true);
    try {
      const r = await apiFetch<{
        code: string;
        printError: string | null;
        slip: BrowserSlip | null;
      }>("/api/cash-transactions", {
        body: {
          kind,
          category,
          includeInProfit,
          amount,
          person: person.trim() || null,
          note: note.trim() || null,
          print,
        },
        idempotencyKey: key,
      });
      const inBrowser = openSlip(r);
      toast.success(
        `Đã lưu ${CASH_KIND_LABEL[kind].toLowerCase()} ${r.code}`,
        `${category} · ${formatMoney(amount!)}đ${print && !inBrowser ? " · đã gửi lệnh in" : ""}`,
      );
      if (r.printError) toast.info("Chưa in được phiếu", r.printError);
      setAmount(null);
      setPerson("");
      setNote("");
      setInclude(false);
      setKey(newKey("cash"));
      await reloadShift();
    } catch (e) {
      toast.error("Chưa lưu được phiếu", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** Hủy phiếu lập nhầm: cần quyền hoàn tiền, thu ngân nhờ quản lý nhập PIN. */
  async function voidVoucher(v: (typeof vouchers)[number], reason: string) {
    setVoidBusy(true);
    try {
      await withApproval(
        { permission: P.REFUND, what: `hủy ${v.code}`, userName: me.name },
        (approval) =>
          apiFetch(`/api/cash-transactions/${v.id}`, {
            method: "DELETE",
            body: { reason },
            approval,
          }),
      );
      toast.success(`Đã hủy ${v.code}`, `${v.category} ${formatMoney(v.amount)}đ`);
      setVoiding(null);
      await reloadShift();
    } catch (e) {
      if (!(e instanceof ApprovalCancelled)) toast.error("Chưa hủy được phiếu", errorMessage(e));
    } finally {
      setVoidBusy(false);
    }
  }

  const sumIn = vouchers.filter((v) => v.kind === "IN").reduce((s, v) => s + v.amount, 0);
  const sumOut = vouchers.filter((v) => v.kind === "OUT").reduce((s, v) => s + v.amount, 0);
  const quick = [50_000, 100_000, 150_000, 200_000, 500_000];
  const chip = (on: boolean) =>
    cn(
      "min-h-11 rounded-ctl border px-2 py-2 text-[13px] font-semibold",
      on ? "border-brand-700 bg-brand-700 text-white" : "border-line-2 bg-white hover:bg-sunk",
    );

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title="Phiếu thu · chi nhanh trong ca"
      description={shift.open ? `${shift.open.name} · ${shift.open.openedBy}` : undefined}
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="primary"
            size="lg"
            loading={busy}
            disabled={!!blocked}
            onClick={() => void save()}
            data-testid="luu-phieu"
          >
            {blocked ?? `Lưu${print ? " và in" : ""} ${CASH_KIND_LABEL[kind].toLowerCase()}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="grid grid-cols-2 rounded-xl bg-sunk p-1" role="tablist">
            {(["OUT", "IN"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => switchKind(k)}
                className={cn(
                  "flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold",
                  kind === k ? "bg-white text-ink shadow-sm" : "text-subtle",
                )}
              >
                {k === "OUT" ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}
                {CASH_KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-bold">Loại {CASH_KIND_LABEL[kind].toLowerCase()}</span>
            <div className="grid auto-rows-fr grid-cols-2 gap-2">
              {CASH_CATEGORIES[kind].map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  className={chip(category === c)}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="@container flex flex-col gap-2">
            <span className="text-sm font-bold">Số tiền</span>
            <MoneyInput
              value={amount}
              onChange={setAmount}
              className="h-14 text-[26px] font-bold"
              aria-label="Số tiền"
              data-autofocus
              onKeyDown={(e) => e.key === "Enter" && void save()}
            />
            <div className="grid grid-cols-6 gap-2 @min-[396px]:grid-cols-5">
              {quick.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmount(v)}
                  aria-pressed={amount === v}
                  className={cn(
                    "num min-h-11 rounded-ctl border px-1 text-[13px] font-semibold @max-[396px]:col-span-2 @max-[396px]:nth-[n+4]:col-span-3",
                    amount === v ? "border-brand-700 bg-brand-50" : "border-line-2 bg-white",
                  )}
                >
                  {formatMoney(v)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 min-[420px]:grid-cols-2">
            <Field label={kind === "OUT" ? "Người nhận tiền" : "Người nộp tiền"}>
              <Input
                value={person}
                onChange={(e) => setPerson(e.target.value)}
                placeholder={kind === "OUT" ? "Ví dụ: đại lý đá" : "Ví dụ: Hòa · quản lý"}
                maxLength={100}
              />
            </Field>
            <Field label="Ghi chú" required={category === OTHER_CATEGORY}>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={kind === "OUT" ? "Ví dụ: 3 bao đá viên" : "Ví dụ: 2 thùng vỏ chai"}
                maxLength={255}
              />
            </Field>
          </div>
          <div className="rounded-ctl bg-soft p-3 text-[13px] leading-5 text-muted">
            {kind === "OUT"
              ? "Chi bằng tiền mặt trong két · trừ vào tiền mặt lý thuyết khi kết ca."
              : "Nộp vào két · cộng vào tiền mặt lý thuyết khi kết ca."}{" "}
            Lưu là mở két.
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox checked={print} onChange={setPrint} label="In phiếu" />
            <Checkbox checked={includeInProfit} onChange={setInclude} label="Tính vào lãi lỗ" />
          </div>
        </div>
        <aside className="flex min-w-0 flex-col overflow-hidden rounded-card border border-line">
          <div className="border-b border-line bg-soft px-4 py-3 text-sm font-semibold">
            Phiếu trong {shift.open?.name ?? "ca"}
          </div>
          <div className="thin-scroll flex flex-col divide-y divide-line-soft px-4 md:h-0 md:flex-1 md:overflow-y-auto">
            {vouchers.length === 0 ? (
              <p className="py-6 text-center text-sm text-subtle">Chưa có phiếu nào.</p>
            ) : (
              vouchers.map((v) =>
                voiding?.id === v.id ? (
                  <div
                    key={v.id}
                    className="flex flex-col gap-2 rounded-[12px] border border-danger-100 bg-white px-3 py-2.5"
                  >
                    <span className="text-[13px]">
                      Hủy <b>{v.code}</b> · {v.category} {formatMoney(v.amount)}đ
                    </span>
                    <Input
                      autoFocus
                      value={voiding.reason}
                      onChange={(e) => setVoiding({ id: v.id, reason: e.target.value })}
                      placeholder="Lý do hủy, ví dụ: gõ nhầm số tiền"
                      maxLength={255}
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setVoiding(null)}>
                        Giữ lại
                      </Button>
                      <Button
                        size="sm"
                        variant="danger-solid"
                        loading={voidBusy}
                        disabled={voiding.reason.trim().length < 2}
                        onClick={() => void voidVoucher(v, voiding.reason.trim())}
                      >
                        Hủy phiếu
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={v.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto_40px] items-center gap-x-2 gap-y-1 py-3"
                  >
                    <span
                      className={cn(
                        "col-start-1 row-start-1 justify-self-start rounded px-1.5 py-0.5 text-xs font-medium",
                        v.kind === "OUT"
                          ? "bg-danger-50 text-danger-700"
                          : "bg-brand-50 text-brand-700",
                      )}
                    >
                      {v.code}
                    </span>
                    <span className="col-start-1 row-start-2 min-w-0 text-[13px]">
                      <b className="block">{v.category}</b>
                      <span className="text-subtle">
                        {formatTime(v.at)} · {v.by}
                        {v.note ? ` · ${v.note}` : ""}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "num col-start-2 row-span-2 row-start-1 text-right text-sm font-semibold",
                        v.kind === "OUT" ? "text-danger-700" : "text-brand-700",
                      )}
                    >
                      {v.kind === "OUT" ? "−" : "+"}
                      {formatMoney(v.amount)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Hủy ${v.code}`}
                      title="Hủy phiếu lập nhầm"
                      onClick={() => setVoiding({ id: v.id, reason: "" })}
                      className="col-start-3 row-span-2 row-start-1 grid size-10 place-items-center rounded-lg text-subtle hover:bg-danger-50 hover:text-danger-700"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ),
              )
            )}
          </div>
          <div className="num grid grid-cols-2 gap-2 border-t border-line bg-soft px-4 py-3 text-sm text-muted">
            <span>
              Thu <b className="text-ink">{formatMoney(sumIn)}đ</b>
            </span>
            <span className="text-right">
              Chi <b className="text-ink">{formatMoney(sumOut)}đ</b>
            </span>
          </div>
        </aside>
      </div>
    </Dialog>
  );
}

// ───────────────────────────── Kết ca ─────────────────────────────

export function CloseShiftDialog({ onClose }: { onClose: () => void }) {
  const { shift, reloadShift, setup, selectOrder, setMode, browserPrint } = usePos();
  const [view, setView] = useState<ShiftView | null>(shift.detail);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [reason, setReason] = useState("");
  const [slips, setSlips] = useState<Record<string, number | null>>({});
  const [print, setPrint] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ shift: ShiftView; printError: string | null } | null>(null);
  const key = useMemo(() => newKey("shift-close"), []);

  // Số liệu mới nhất lúc mở hộp kết ca (khoản thu trên máy khác cũng tính)
  async function refresh() {
    const r = await apiFetch<{ shift: ShiftView | null }>("/api/shifts/current");
    setView(r.shift);
  }
  useEffect(() => {
    let alive = true;
    apiFetch<{ shift: ShiftView | null }>("/api/shifts/current")
      .then((r) => alive && setView(r.shift))
      .catch((e) => toast.error("Không tải được số liệu ca", errorMessage(e)));
    return () => {
      alive = false;
    };
  }, []);

  const rows = DENOMINATIONS.map((value) => ({ value, qty: counts[value] ?? 0 }));
  const counted = countTotal(rows);
  const s = view?.summary;
  const expected = s?.expectedCash ?? 0;
  const [foreign, updateForeign] = useState<Record<string, string>>({});
  const fxRows = (s?.foreign ?? []).map((r) => ({
    code: r.code,
    expected: r.expected,
    counted: minorUnits(foreign[r.code] ?? "", r.code),
  }));
  const fxDiff = fxRows.some((r) => r.counted != null && r.counted !== r.expected);
  const diff = counted - expected;
  const started = counted > 0 || expected === 0;
  const terminals = useMemo(() => {
    const card = setup.payment.methods.find((m) => m.kind === "CARD");
    const set = new Set([...(card?.terminals ?? []), ...(s?.cards.map((c) => c.terminal) ?? [])]);
    return [...set];
  }, [setup.payment.methods, s?.cards]);
  const nonCash = s?.byMethod.filter((m) => m.kind !== "CASH" && m.kind !== "DEPOSIT") ?? [];

  const blocked = !view
    ? "Không có ca đang mở"
    : counted === 0 && expected > 0
      ? "Đếm tiền trong két"
      : fxRows.some((r) => r.counted === null)
        ? "Đếm từng loại ngoại tệ"
        : (diff !== 0 || fxDiff) && !reason.trim()
          ? "Ghi lý do chênh lệch"
          : null;

  async function submit() {
    if (!view || blocked) return;
    setBusy(true);
    try {
      const r = await apiFetch<{
        shift: ShiftView;
        printError: string | null;
        slip: BrowserSlip | null;
      }>(`/api/shifts/${view.id}/close`, {
        body: {
          foreignCount: fxRows,
          expectedCash: expected,
          countedCash: counted,
          cashCount: rows.filter((r) => r.qty > 0),
          reason: reason.trim() || null,
          cardSlips: terminals.map((t) => ({ terminal: t, amount: slips[t] ?? null })),
          print,
        },
        idempotencyKey: key,
      });
      setDone(r);
      openSlip(r);
      if (r.printError) toast.info("Chưa in được phiếu bàn giao", r.printError);
      await reloadShift();
    } catch (e) {
      toast.error("Chưa kết ca được", errorMessage(e));
      if (e instanceof ApiError && e.code === "CONFLICT") await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function openDrawer() {
    if (!view) return;
    try {
      await apiFetch(`/api/shifts/${view.id}/drawer`, { method: "POST" });
      toast.success("Đã mở két để đếm tiền");
    } catch (e) {
      toast.error("Chưa mở được két", errorMessage(e));
    }
  }

  async function reprint(id: string) {
    try {
      const r = await apiFetch<PrintOutcome>(`/api/shifts/${id}/print`, { method: "POST" });
      printed(r, "Đã gửi lệnh in lại phiếu bàn giao ca");
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    }
  }

  if (done) {
    const d = done.shift;
    return (
      <Dialog open onClose={onClose} size="md" label={`Đã kết ${d.name}`}>
        <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 size={56} className="text-brand-700" />
          <div className="text-[22px] font-bold">Đã kết {d.name}</div>
          <div className="num text-sm leading-relaxed text-ink-2">
            Bàn giao {formatMoney(d.countedCash ?? 0)}đ · chênh lệch{" "}
            <b className={d.difference ? "text-danger-700" : "text-brand-700"}>
              {formatSigned(d.difference ?? 0)}đ
            </b>
            <br />
            {d.summary.receipts} hóa đơn · doanh thu {formatMoney(d.summary.revenue)}đ
            {print && !browserPrint && !done.printError ? " · đã gửi lệnh in phiếu bàn giao" : ""}
          </div>
          <div className="mt-2 flex flex-wrap justify-center gap-2.5">
            <Button variant="outline" size="lg" onClick={() => void reprint(d.id)}>
              <Printer size={16} /> In lại phiếu
            </Button>
            <Button
              variant="primary"
              size="lg"
              onClick={() => {
                onClose();
                selectOrder(null);
                setMode("floor");
              }}
            >
              Về sơ đồ bàn
            </Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="full"
      title={view ? `Kết ${view.name}` : "Kết ca"}
      description={
        view && s
          ? `${view.openedBy} · mở ${formatTime(view.openedAt)} · ${s.receipts} hóa đơn · doanh thu ca ${formatMoney(s.revenue)}đ`
          : "Đang tải số liệu ca…"
      }
      footer={
        view && s ? (
          <>
            <div className="mr-auto flex flex-col gap-1">
              <Checkbox checked={print} onChange={setPrint} label="In phiếu bàn giao ca" />
              {diff !== 0 && !blocked ? (
                <p className="flex items-center gap-1.5 text-[13px] text-danger-700">
                  <AlertTriangle size={14} /> Kết ca xong không sửa được số đếm.
                </p>
              ) : null}
            </div>
            <Button
              variant="primary"
              size="xl"
              loading={busy}
              disabled={!!blocked}
              onClick={() => void submit()}
              data-testid="xac-nhan-ket-ca"
            >
              {blocked ?? `Kết ca · bàn giao ${formatMoney(counted)}đ`}
            </Button>
          </>
        ) : null
      }
    >
      {!view || !s ? (
        <p className="py-10 text-center text-subtle">
          {view === null ? "Không có ca đang mở." : "Đang tải…"}
        </p>
      ) : (
        <div className="flex flex-wrap gap-6">
          <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-3">
            {s.collectors?.length ? (
              <p className="text-sm text-subtle">
                Người thu tiền · <strong className="text-ink">{s.collectors.join(", ")}</strong>
              </p>
            ) : null}
            <h3 className="text-[15px] font-bold">Tiền mặt trong két theo phần mềm</h3>
            <div className="num flex flex-col gap-2 rounded-[14px] bg-sunk px-4 py-3.5 text-sm">
              <Line label="Tiền đầu ca" value={formatMoney(s.openingCash)} />
              <Line
                label={`+ Thu tiền mặt · ${s.byMethod.find((m) => m.kind === "CASH")?.count ?? 0} lần`}
                value={formatMoney(s.cashSales)}
              />
              {s.cashVoids ? (
                <Line
                  label="− Hủy khoản tiền mặt của ca trước"
                  value={`−${formatMoney(s.cashVoids)}`}
                  danger
                />
              ) : null}
              {s.cashRefunds ? (
                <Line
                  label={`− Hoàn tiền mặt cho khách · ${
                    s.refunds?.byMethod.find((m) => m.kind === "CASH")?.count ?? 0
                  } phiếu`}
                  value={`−${formatMoney(s.cashRefunds)}`}
                  danger
                />
              ) : null}
              <Line
                label={`+ Phiếu thu · ${s.vouchers.filter((v) => v.kind === "IN").length} phiếu`}
                value={formatMoney(s.cashIn)}
              />
              <Line
                label={`− Phiếu chi · ${
                  s.vouchers
                    .filter((v) => v.kind === "OUT")
                    .map((v) => v.category.toLowerCase())
                    .slice(0, 3)
                    .join(", ") || "0 phiếu"
                }`}
                value={s.cashOut ? `−${formatMoney(s.cashOut)}` : "0"}
                danger={s.cashOut > 0}
              />
              <div className="h-px bg-line-2" />
              <div className="flex items-baseline justify-between">
                <b>Tiền mặt lý thuyết</b>
                <b className="text-[22px]" data-testid="tien-ly-thuyet">
                  {formatMoney(expected)}
                </b>
              </div>
            </div>

            <ShiftDepositDetails deposits={s.deposits} />
            <h3 className="mt-1 text-[15px] font-bold">Không vào két</h3>
            {nonCash.length ? (
              <div className="num grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
                {nonCash.map((m) => (
                  <div key={m.name} className="rounded-[12px] border border-line px-2 py-2.5">
                    <div className="text-base font-bold">{formatMoney(m.amount)}</div>
                    <div className="text-xs text-subtle">{m.name}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-subtle">
                {s.deposits?.receivedBank
                  ? "Chuyển khoản cọc đã ghi ở phần đối soát."
                  : "Ca này chưa thu chuyển khoản, thẻ."}
              </p>
            )}

            {terminals.length ? (
              <>
                <h3 className="mt-1 text-[15px] font-bold">Đối chiếu tiền thẻ theo máy POS</h3>
                <p className="-mt-1.5 text-[13px] text-subtle">
                  In phiếu tổng kết trên từng máy POS, nhập số tiền in trên phiếu.
                </p>
                <div className="flex flex-col gap-2">
                  {terminals.map((t) => {
                    const exp = s.cards.find((c) => c.terminal === t)?.amount ?? 0;
                    const slip = slips[t] ?? null;
                    return (
                      <div key={t} className="flex flex-wrap items-center gap-3 text-sm">
                        <span className="min-w-0 flex-1">
                          <b className="block">{t}</b>
                          <span className="num text-[13px] text-subtle">
                            Phần mềm ghi {formatMoney(exp)}đ
                          </span>
                        </span>
                        <div className="w-32 sm:w-[150px]">
                          <MoneyInput
                            value={slip}
                            onChange={(v) => setSlips((x) => ({ ...x, [t]: v }))}
                            placeholder="Số trên phiếu"
                            aria-label={`Số trên phiếu tổng kết ${t}`}
                          />
                        </div>
                        <span
                          className={cn(
                            "num w-[96px] text-right text-[13px] font-semibold",
                            slip == null
                              ? "text-subtle"
                              : slip === exp
                                ? "text-brand-700"
                                : "text-danger-700",
                          )}
                        >
                          {slip == null
                            ? "chưa nhập"
                            : slip === exp
                              ? "khớp"
                              : `lệch ${formatSigned(slip - exp)}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}

            {s.openOrders.count ? (
              <div className="rounded-[12px] border border-gold-100 bg-gold-50 px-3.5 py-3 text-[13px] leading-relaxed">
                <b className="text-gold-900">
                  Còn {s.openOrders.count} đơn chưa thanh toán (
                  {s.openOrders.labels.slice(0, 6).join(", ")}
                  {s.openOrders.count > 6 ? "…" : ""}).
                </b>{" "}
                Đơn đang mở giữ nguyên, tiền thu sau sẽ vào ca kế tiếp.
              </div>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">Đếm tiền trong két</h3>
              {browserPrint ? null : (
                <Button size="sm" variant="outline" onClick={() => void openDrawer()}>
                  <Vault size={15} /> Mở két
                </Button>
              )}
            </div>
            {rows.map((r) => (
              <div key={r.value} className="flex items-center gap-3">
                <span className="num w-[84px] text-sm font-semibold">{formatMoney(r.value)}</span>
                <div className="flex items-center rounded-[10px] border border-line-2">
                  <button
                    type="button"
                    aria-label={`Bớt một tờ ${formatMoney(r.value)}`}
                    onClick={() =>
                      setCounts((c) => ({ ...c, [r.value]: Math.max(0, (c[r.value] ?? 0) - 1) }))
                    }
                    className="flex h-9 w-9 items-center justify-center"
                  >
                    <Minus size={15} />
                  </button>
                  <input
                    inputMode="numeric"
                    aria-label={`Số tờ ${formatMoney(r.value)}`}
                    value={r.qty || ""}
                    placeholder="0"
                    onChange={(e) => {
                      const n = Number(e.target.value.replace(/\D/g, "").slice(0, 5)) || 0;
                      setCounts((c) => ({ ...c, [r.value]: n }));
                    }}
                    className="num h-9 w-12 bg-transparent text-center font-bold outline-none"
                  />
                  <button
                    type="button"
                    aria-label={`Thêm một tờ ${formatMoney(r.value)}`}
                    onClick={() => setCounts((c) => ({ ...c, [r.value]: (c[r.value] ?? 0) + 1 }))}
                    className="flex h-9 w-9 items-center justify-center"
                  >
                    <Plus size={15} />
                  </button>
                </div>
                <span className="num ml-auto text-sm text-ink-2">
                  {formatMoney(r.value * r.qty)}
                </span>
              </div>
            ))}
            <div className="h-px bg-line" />
            <div className="num flex items-baseline justify-between">
              <span className="font-semibold">Tiền đếm được</span>
              <span className="text-[22px] font-bold" data-testid="tien-dem-duoc">
                {formatMoney(counted)}đ
              </span>
            </div>
            {/* Chưa đếm thì chưa hiện chênh lệch, tránh thu ngân thấy số âm lớn rồi hoảng */}
            {started ? (
              <div
                className={cn(
                  "num flex items-baseline justify-between rounded-[12px] px-3 py-2.5",
                  diff === 0 ? "bg-brand-50" : "bg-danger-50",
                )}
              >
                <span className="font-semibold">Chênh lệch</span>
                <span
                  className={cn(
                    "text-[20px] font-bold",
                    diff === 0 ? "text-brand-700" : "text-danger-700",
                  )}
                >
                  {formatSigned(diff)}đ
                </span>
              </div>
            ) : null}
            {fxRows.map((r) => (
              <Field
                key={r.code}
                label={"Đếm " + r.code + " · lý thuyết " + foreignText(r.expected, r.code)}
              >
                <Input
                  value={foreign[r.code] ?? ""}
                  inputMode="decimal"
                  onChange={(e) => updateForeign({ ...foreign, [r.code]: e.target.value })}
                />
              </Field>
            ))}
            {(started && diff !== 0) || fxDiff ? (
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Lý do chênh lệch (bắt buộc)"
                aria-label="Lý do chênh lệch"
                maxLength={255}
                className="border-danger-600"
              />
            ) : null}
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Line({ label, value, danger }: { label: ReactNode; value: string; danger?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span>{label}</span>
      <span className={danger ? "text-danger-700" : undefined}>{value}</span>
    </div>
  );
}
