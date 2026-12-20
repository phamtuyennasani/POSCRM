"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Minus, Plus, Search, UserPlus, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button, Spinner } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { useApproval } from "@/components/auth/approval";
import { apiFetch, ApiError, errorMessage } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/cn";
import { P } from "@/modules/auth/permissions";
import { splitShares } from "@/modules/payments/split";
import { initials } from "@/lib/text";
import { OrderDialogTitle } from "./order-dialog-title";
import { usePos } from "./pos-app";
import type { OrderView } from "./types";

// Hộp thoại phụ của màn thanh toán (1B.3): gắn khách hàng (1B.3.8), chia đều (1B.3.7),
// hủy khoản đã thu. Theo màn "Gắn khách hàng", "Chia đều theo đầu người" của bộ giao diện.

interface CustomerHit {
  id: string;
  name: string;
  phone: string;
  note: string | null;
  visits: number;
  tier?: string | null;
  points?: number;
}

const phoneText = (p: string) =>
  p.length === 10 ? `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p;

function CustomerIdentity({ customer }: { customer: Pick<CustomerHit, "name" | "phone"> }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden
        className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800"
      >
        {initials(customer.name)}
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold">{customer.name}</span>
        <span className="num block text-sm text-muted">{phoneText(customer.phone)}</span>
      </span>
    </span>
  );
}

export function CustomerDialog({ onClose }: { onClose: () => void }) {
  const { order, mutate } = usePos();
  const searchInput = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [result, setResult] = useState<{ customers: CustomerHit[] } | { error: string } | null>(
    null,
  );
  const [retry, setRetry] = useState(0);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ phone: "", name: "", note: "" });
  const [busy, setBusy] = useState(false);
  const query = q.trim();
  const digits = query.replace(/\D/g, "");
  const searching = digits.length >= 3 || (query.match(/\p{L}/gu)?.length ?? 0) >= 2;
  const helpId = useId();

  function changeQuery(next: string) {
    if (next.trim() !== query) setResult(null);
    setQ(next);
  }

  // Khi mở, Dialog ghi nhớ nút gọi trước khi đặt tiêu điểm. Khi trở về từ
  // biểu mẫu tạo khách, ô tìm vừa được gắn lại trong cùng một hộp thoại.
  useEffect(() => {
    if (!adding) searchInput.current?.focus({ preventScroll: true });
  }, [adding]);

  useEffect(() => {
    if (!searching || adding) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await apiFetch<{ customers: CustomerHit[] }>(
          `/api/customers?q=${encodeURIComponent(query)}`,
          { signal: ctl.signal },
        );
        if (!ctl.signal.aborted) setResult(r);
      } catch (e) {
        if (!ctl.signal.aborted) setResult({ error: errorMessage(e) });
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [query, searching, adding, retry]);

  if (!order) return null;
  const hits = result && "customers" in result ? result.customers : [];
  const error = result && "error" in result ? result.error : null;
  const title = adding ? "Thêm khách mới" : "Gắn khách hàng";

  async function attach(customerId: string | null, name?: string) {
    setBusy(true);
    const r = await mutate((o) =>
      apiFetch(`/api/orders/${o.id}/customer`, { body: { version: o.version, customerId } }),
    );
    setBusy(false);
    if (r !== undefined) {
      toast.success(customerId ? `Đã gắn ${name ?? "khách"} vào đơn` : "Đã bỏ khách khỏi đơn");
      onClose();
    }
  }

  async function create() {
    setBusy(true);
    try {
      const r = await apiFetch<{ customer: CustomerHit }>("/api/customers", {
        body: { phone: form.phone, name: form.name, note: form.note || null },
      });
      setBusy(false);
      await attach(r.customer.id, r.customer.name);
    } catch (e) {
      setBusy(false);
      const existing =
        e instanceof ApiError && e.code === "CONFLICT"
          ? (e.details as { customer?: CustomerHit } | null)?.customer
          : null;
      if (existing) {
        toast.info(
          `Số điện thoại đã đăng ký cho ${existing.name}`,
          "Chọn khách trong danh sách để gắn vào đơn.",
        );
        setAdding(false);
        changeQuery(existing.phone);
        return;
      }
      toast.error("Chưa thêm được khách", errorMessage(e));
    }
  }

  function addCustomer() {
    const byPhone = digits.length >= 3;
    setForm({
      phone: byPhone ? digits : "",
      name: !byPhone && /\p{L}/u.test(query) ? query : "",
      note: "",
    });
    setAdding(true);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      className="max-w-[496px]"
      label={title}
      title={<OrderDialogTitle>{title}</OrderDialogTitle>}
      footer={
        adding ? (
          <>
            <Button disabled={busy} onClick={() => setAdding(false)}>
              <ArrowLeft size={16} aria-hidden /> Quay lại tìm
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!form.phone.trim() || !form.name.trim()}
              onClick={() => void create()}
            >
              Lưu và gắn vào đơn
            </Button>
          </>
        ) : undefined
      }
    >
      {order.customer && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-ctl bg-brand-50 px-3 py-2">
          <div className="min-w-0">
            <div className="mb-1 text-xs font-semibold text-brand-800">Khách đang gắn</div>
            <CustomerIdentity customer={order.customer} />
          </div>
          <Button
            className="shrink-0 px-3 text-[13px] pointer-coarse:min-h-11"
            onClick={() => void attach(null)}
            disabled={busy}
          >
            Bỏ gắn
          </Button>
        </div>
      )}

      {adding ? (
        <div className="grid gap-4" data-testid="them-khach">
          <Field label="Số điện thoại" required>
            <Input
              type="tel"
              autoComplete="off"
              className="num h-11"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="0903 456 789"
              autoFocus={!form.phone}
            />
          </Field>
          <Field label="Tên khách" required>
            <Input
              autoComplete="off"
              className="h-11"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Họ và tên"
              autoFocus={!!form.phone}
            />
          </Field>
          <Field label="Ghi chú (tùy chọn)">
            <Input
              className="h-11"
              placeholder="Sở thích, dị ứng hoặc yêu cầu riêng"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </Field>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex min-h-12 items-center gap-3 rounded-ctl border border-line-strong bg-white pr-1 pl-3 focus-within:border-brand-700 focus-within:ring-2 focus-within:ring-brand-100">
            <Search size={18} className="text-brand-700" aria-hidden />
            <input
              ref={searchInput}
              data-autofocus
              inputMode="search"
              autoComplete="off"
              maxLength={50}
              value={q}
              onChange={(e) => changeQuery(e.target.value)}
              placeholder="Tên hoặc số điện thoại"
              className="h-11 min-w-0 flex-1 bg-transparent text-[15px] placeholder:text-ghost outline-none"
              aria-label="Tìm khách hàng"
              aria-describedby={helpId}
            />
            {q && (
              <button
                type="button"
                aria-label="Xóa từ khóa"
                className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-sunk pointer-coarse:size-11"
                onClick={() => {
                  changeQuery("");
                  searchInput.current?.focus();
                }}
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>

          <div
            className={cn(
              "flex gap-3",
              hits.length
                ? "flex-wrap items-center justify-between"
                : "flex-col sm:flex-row sm:items-center sm:justify-between",
            )}
          >
            <div role="status" id={helpId} className="text-[13px] leading-5 text-subtle">
              {!searching ? (
                "Nhập từ 2 chữ cái hoặc 3 chữ số"
              ) : !result ? (
                <span className="flex items-center gap-2">
                  <Spinner /> Đang tìm khách…
                </span>
              ) : error ? (
                <span className="text-danger-700">Chưa tìm được khách</span>
              ) : hits.length === 0 ? (
                "Không tìm thấy khách phù hợp"
              ) : (
                <span className="font-semibold text-ink-2">{hits.length} khách phù hợp</span>
              )}
            </div>
            <Button
              variant={hits.length || error ? "outline" : "primary"}
              onClick={addCustomer}
              disabled={busy}
              className="h-11 shrink-0"
            >
              <UserPlus size={16} aria-hidden /> Thêm khách mới
            </Button>
          </div>
          {error && (
            <div className="flex items-center gap-3 border-t border-line pt-3 text-sm">
              <p className="min-w-0 flex-1 text-muted">{error}</p>
              <Button
                disabled={busy}
                onClick={() => {
                  setResult(null);
                  setRetry((n) => n + 1);
                }}
              >
                Thử lại
              </Button>
            </div>
          )}
          {hits.length > 0 && (
            <ul
              aria-label="Kết quả tìm khách"
              className="divide-y divide-line-soft border-t border-line"
            >
              {hits.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void attach(c.id, c.name)}
                    className="flex min-h-16 w-full items-center justify-between gap-3 rounded-ctl px-2 py-3 text-left hover:bg-soft focus-visible:bg-soft"
                  >
                    <span className="min-w-0">
                      <CustomerIdentity customer={c} />
                      <span className="mt-1 block pl-[52px] text-[13px] text-subtle">
                        {[
                          c.visits ? `${c.visits} lần đến` : "Khách mới",
                          c.tier,
                          c.points != null && `${formatMoney(c.points)} điểm`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {c.note && (
                        <span className="mt-1 block pl-[52px] text-[13px] text-muted">
                          {c.note}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-700">
                      Gắn <ArrowRight size={16} aria-hidden />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** Chọn số người chia đều; mỗi phần làm tròn lên 1.000đ, người cuối trả phần còn lại. */
export function SplitEvenDialog({
  base,
  guests,
  current,
  locked,
  onPick,
  onClose,
}: {
  base: number;
  guests: number;
  current: number | null;
  locked: boolean;
  onPick: (count: number | null) => void;
  onClose: () => void;
}) {
  const [n, setN] = useState(current ?? Math.max(2, Math.min(guests, 20)));
  const shares = splitShares(base, n);
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Chia đều theo đầu người"
      description={`Chia ${formatMoney(base)}đ. Mỗi phần làm tròn lên 1.000đ, người cuối trả phần còn lại.`}
      footer={
        <>
          {current && !locked ? (
            <Button variant="ghost" onClick={() => (onPick(null), onClose())}>
              Bỏ chia đều
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={locked}
            onClick={() => (onPick(n), onClose())}
            data-testid="bat-dau-chia"
          >
            Chia {n} người
          </Button>
        </>
      }
    >
      {locked ? (
        <p className="mb-3 rounded-[12px] bg-warn-100 px-3 py-2 text-[13px] text-warn-900">
          Đã có người trả theo cách chia {current} người. Muốn đổi số người thì hủy các khoản đã thu
          trước.
        </p>
      ) : null}
      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          aria-label="Bớt một người"
          disabled={locked || n <= 2}
          onClick={() => setN(n - 1)}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-line-2 bg-white hover:bg-sunk disabled:text-ghost"
        >
          <Minus size={18} />
        </button>
        <div className="text-center">
          <div className="num text-[40px] leading-none font-bold">{n}</div>
          <div className="mt-1 text-[13px] text-subtle">người</div>
        </div>
        <button
          type="button"
          aria-label="Thêm một người"
          disabled={locked || n >= 20}
          onClick={() => setN(n + 1)}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-line-2 bg-white hover:bg-sunk disabled:text-ghost"
        >
          <Plus size={18} />
        </button>
      </div>
      <div className="mt-4 flex flex-col gap-1 text-sm">
        {shares.map((s, i) => (
          <div
            key={i}
            className={cn(
              "flex justify-between rounded-[10px] px-3 py-1.5",
              i % 2 === 0 && "bg-sunk",
            )}
          >
            <span>Người {i + 1}</span>
            <span className="num font-semibold">{formatMoney(s)}đ</span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

const VOID_REASONS = ["Bấm nhầm hình thức", "Nhập sai số tiền", "Khách đổi cách trả"];

/** Hủy khoản đã thu khi đơn chưa xong: cần quyền hoàn tiền, thu ngân nhờ quản lý nhập PIN. */
export function VoidPaymentDialog({
  payment,
  onClose,
}: {
  payment: OrderView["payments"][number];
  onClose: () => void;
}) {
  const { mutate, me } = usePos();
  const withApproval = useApproval();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const r = await mutate((o) =>
      withApproval(
        {
          permission: P.REFUND,
          what: `hủy khoản ${payment.label.toLowerCase()} đã thu`,
          userName: me.name,
        },
        (approval) =>
          apiFetch(`/api/orders/${o.id}/payments/${payment.id}`, {
            method: "DELETE",
            body: { version: o.version, reason: reason.trim() },
            approval,
          }),
      ),
    );
    setBusy(false);
    if (r !== undefined) {
      toast.success(`Đã hủy khoản ${payment.label} ${formatMoney(payment.amount)}đ`);
      onClose();
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Hủy khoản đã thu"
      description={`${payment.label} · ${formatMoney(payment.amount)}đ${payment.by ? ` · ${payment.by} thu` : ""}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Giữ lại
          </Button>
          <Button
            variant="danger-solid"
            loading={busy}
            disabled={!reason.trim()}
            onClick={() => void submit()}
          >
            Hủy khoản thu
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-subtle">
        Khoản thu không bị xóa, nhật ký ghi người hủy, lý do và người duyệt. Tiền mặt đã nhận thì
        trả lại khách.
      </p>
      <div className="mb-3 flex flex-wrap gap-2">
        {VOID_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setReason(r)}
            className={cn(
              "h-9 rounded-full border px-3.5 text-[13px] font-semibold",
              reason === r
                ? "border-brand-700 bg-brand-50 text-brand-700"
                : "border-line-2 bg-white",
            )}
          >
            {r}
          </button>
        ))}
      </div>
      <Field label="Lý do" required>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} />
      </Field>
    </Dialog>
  );
}
