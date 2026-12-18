"use client";

import { useEffect, useState } from "react";
import { Minus, Plus, Search, UserPlus, UserRound } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { useApproval } from "@/components/auth/approval";
import { apiFetch, ApiError, errorMessage } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/cn";
import { P } from "@/modules/auth/permissions";
import { splitShares } from "@/modules/payments/split";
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

export function CustomerDialog({ onClose }: { onClose: () => void }) {
  const { order, mutate } = usePos();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CustomerHit[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ phone: "", name: "", note: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const query = q.trim();
    if (query.replace(/\D/g, "").length < 3 && query.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await apiFetch<{ customers: CustomerHit[] }>(
          `/api/customers?q=${encodeURIComponent(query)}`,
          { signal: ctl.signal },
        );
        setHits(r.customers);
      } catch (e) {
        if ((e as Error).name !== "AbortError") toast.error("Không tìm được", errorMessage(e));
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  if (!order) return null;
  const searching = q.trim().replace(/\D/g, "").length >= 3 || q.trim().length >= 2;
  const list = searching ? hits : null;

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
          `Số này đã có: ${existing.name}`,
          "Đã hiện khách trong danh sách để gắn vào đơn.",
        );
        setAdding(false);
        setQ(existing.phone);
        return;
      }
      toast.error("Chưa thêm được khách", errorMessage(e));
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="Gắn khách hàng"
      description="Tìm theo số điện thoại, hoặc thêm khách mới ngay tại quầy."
    >
      {order.customer ? (
        <div className="mb-4 flex items-center gap-3 rounded-[14px] border border-brand-200 bg-brand-50 px-4 py-3">
          <UserRound size={18} className="text-brand-700" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{order.customer.name}</div>
            <div className="num text-[13px] text-subtle">{phoneText(order.customer.phone)}</div>
          </div>
          <Button size="sm" variant="ghost" onClick={() => void attach(null)} disabled={busy}>
            Bỏ gắn
          </Button>
        </div>
      ) : null}

      {adding ? (
        <div className="flex flex-col gap-3" data-testid="them-khach">
          <Field label="Số điện thoại" required>
            <Input
              inputMode="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="0903 456 789"
              autoFocus
            />
          </Field>
          <Field label="Tên khách" required>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Anh Tuấn"
            />
          </Field>
          <Field label="Ghi chú" hint="Ví dụ: thích ngồi phòng lạnh, dị ứng tôm">
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Quay lại tìm
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!form.phone.trim() || !form.name.trim()}
              onClick={() => void create()}
            >
              Lưu và gắn vào đơn
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="flex h-11 items-center gap-2 rounded-[12px] border border-line-2 bg-white px-3 focus-within:border-brand-700">
            <Search size={16} className="text-subtle" />
            <input
              data-autofocus
              inputMode="tel"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Số điện thoại hoặc tên khách"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
              aria-label="Tìm khách hàng"
            />
          </label>
          <div className="flex min-h-[120px] flex-col gap-1.5">
            {list === null ? (
              <p className="py-6 text-center text-sm text-subtle">
                Gõ ít nhất 3 số điện thoại hoặc 2 chữ của tên.
              </p>
            ) : list.length === 0 ? (
              <p className="py-6 text-center text-sm text-subtle">Chưa có khách nào khớp.</p>
            ) : (
              list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void attach(c.id, c.name)}
                  className="flex items-center gap-3 rounded-[12px] border border-line px-3.5 py-2.5 text-left hover:border-brand-600 hover:bg-brand-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{c.name}</div>
                    <div className="num text-[13px] text-subtle">
                      {phoneText(c.phone)}
                      {c.visits ? ` · đã đến ${c.visits} lần` : " · khách mới"}
                      {c.tier && " · " + c.tier}
                      {c.points != null && " · " + c.points + " điểm"}{" "}
                      {c.note ? ` · ${c.note}` : ""}
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-brand-700">Gắn</span>
                </button>
              ))
            )}
          </div>
          <Button
            variant="soft"
            onClick={() => {
              const digits = q.replace(/\D/g, "");
              setForm({ phone: digits.length >= 9 ? digits : "", name: "", note: "" });
              setAdding(true);
            }}
          >
            <UserPlus size={16} /> Thêm khách mới
          </Button>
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
