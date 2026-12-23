"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/card";
import { Chips } from "@/components/ui/chips";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { ApprovalCancelled, useApproval } from "@/components/auth/approval";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { openSlip } from "@/lib/client/print-slip";
import type { BrowserSlip } from "@/modules/printing/document";
import { cn } from "@/lib/cn";
import { formatMoney, formatQty } from "@/lib/format";
import { P } from "@/modules/auth/permissions";
import { calcRefund, selectAll, type RefundCalc } from "@/modules/refunds/compute";
import { QUICK_REASONS, type RefundBasisView } from "@/modules/refunds/shared";

// Hộp thoại hoàn tiền theo hóa đơn (2.2.2, 2.2.3; KE-HOACH 5.4 "Quy tắc hoàn tiền"): chọn món, số
// lượng, khoản thu khác; số tiền do phần mềm tính; chọn hình thức; bắt buộc lý do.

function newKey() {
  return `refund-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Mở hộp thoại thì gắn vào, đóng thì bỏ ra: mỗi lần mở là một phiếu mới (mã chống bấm trùng mới). */
export function RefundDialog({
  orderId,
  onClose,
  onDone,
}: {
  orderId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const withApproval = useApproval();
  // Ở trang Quản lý, phiếu hoàn lập tại chi nhánh của hóa đơn; ở thu ngân thì theo phiên đăng nhập
  const apiFetch = useBranchApi();
  const { place } = useBranchScope();
  const [basis, setBasis] = useState<RefundBasisView | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [surcharges, setSurcharges] = useState<Set<string>>(new Set());
  const [methodId, setMethodId] = useState("");
  const [reason, setReason] = useState("");
  const [print, setPrint] = useState(true);
  const [restock, setRestock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [key] = useState(newKey);

  useEffect(() => {
    let alive = true;
    apiFetch<RefundBasisView>(`/api/orders/${orderId}/refund`)
      .then((b) => {
        if (!alive) return;
        setBasis(b);
        setMethodId(b.defaultMethodId ?? "");
      })
      .catch((e) => {
        toast.error("Không mở được hoàn tiền", errorMessage(e));
        onClose();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const selection = useMemo(
    () => ({
      lines: Object.entries(qty)
        .filter(([, q]) => q > 0)
        .map(([id, quantity]) => ({ id, quantity })),
      surchargeIds: [...surcharges],
    }),
    [qty, surcharges],
  );
  const calc = useMemo((): { ok: RefundCalc | null; error: string | null } => {
    if (!basis || (!selection.lines.length && !selection.surchargeIds.length))
      return { ok: null, error: null };
    try {
      return { ok: calcRefund(basis, selection), error: null };
    } catch (e) {
      return { ok: null, error: (e as Error).message };
    }
  }, [basis, selection]);
  const amountOf = (id: string) => calc.ok?.items.find((i) => i.id === id)?.amount ?? 0;
  const rounding = calc.ok?.items.find((i) => i.kind === "ROUNDING")?.amount ?? 0;
  const method = basis?.methods.find((m) => m.id === methodId);

  function all() {
    if (!basis) return;
    const sel = selectAll(basis);
    setQty(Object.fromEntries(sel.lines.map((l) => [l.id, l.quantity])));
    setSurcharges(new Set(sel.surchargeIds));
  }

  async function submit() {
    if (!basis || !calc.ok || !method) return;
    setBusy(true);
    try {
      const r = await withApproval(
        {
          permission: P.REFUND,
          what: `Hoàn ${formatMoney(calc.ok.amount)}đ cho hóa đơn ${basis.orderCode}`,
        },
        (approval) =>
          apiFetch<{
            code: string;
            message: string;
            printError: string | null;
            slip: BrowserSlip | null;
          }>("/api/refunds", {
            body: {
              orderId,
              lines: selection.lines.map((l) => ({ id: l.id, quantity: l.quantity / 1000 })),
              surchargeIds: selection.surchargeIds,
              methodId,
              reason: reason.trim(),
              print,
              restock,
            },
            approval,
            idempotencyKey: key,
          }),
      );
      toast.success(
        r.message,
        method.kind === "CASH" ? "Lấy tiền mặt từ két trả khách." : undefined,
      );
      openSlip(r);
      if (r.printError) toast.error("Chưa in được phiếu hoàn", r.printError);
      onDone();
      onClose();
    } catch (e) {
      if (!(e instanceof ApprovalCancelled)) toast.error("Chưa hoàn tiền được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = !!basis && basis.shiftOpen && !!calc.ok && !!method && !!reason.trim();
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={basis ? `Hoàn tiền hóa đơn ${basis.orderCode}` : "Hoàn tiền"}
      description={`${place ? `${place}. ` : ""}Chọn món hoặc khoản thu khác khách trả lại. Số tiền do phần mềm tính theo tiền khách thực trả.`}
      dismissable={!busy}
      footer={
        <>
          <div className="mr-auto">
            <div className="text-[13px] text-subtle">Tiền hoàn</div>
            <div className="num text-[24px] font-bold text-danger-700" data-testid="tien-hoan">
              {formatMoney(calc.ok?.amount ?? 0)}đ
            </div>
          </div>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Thôi
          </Button>
          <Button
            variant="danger-solid"
            loading={busy}
            disabled={!ready}
            onClick={() => void submit()}
          >
            <RotateCcw size={16} /> Hoàn tiền{method ? ` · ${method.name}` : ""}
          </Button>
        </>
      }
    >
      {!basis ? (
        <p className="py-8 text-center text-sm text-subtle">Đang tải…</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="num flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span>
              Khách đã trả <b>{formatMoney(basis.total)}đ</b>
            </span>
            {basis.refundedTotal ? (
              <span>
                Đã hoàn <b className="text-danger-700">{formatMoney(basis.refundedTotal)}đ</b> (
                {basis.refunds.length} phiếu)
              </span>
            ) : null}
            <span>
              Còn hoàn được <b>{formatMoney(basis.remaining)}đ</b>
            </span>
            <Button
              size="sm"
              variant="soft"
              className="ml-auto"
              disabled={basis.remaining <= 0}
              onClick={all}
            >
              Hoàn toàn bộ phần còn lại
            </Button>
          </div>
          {!basis.shiftOpen ? (
            <Notice tone="red">
              Chưa mở ca. Mở ca ở màn thu ngân trước khi hoàn tiền: tiền hoàn ghi vào ca đang mở.
            </Notice>
          ) : null}
          {basis.remaining <= 0 ? <Notice tone="gold">Hóa đơn này đã hoàn hết.</Notice> : null}

          <div className="flex flex-col rounded-card border border-line-soft">
            {basis.lines.map((l) => {
              const left = l.soldQty - l.refundedQty;
              const q = qty[l.id] ?? 0;
              const set = (v: number) =>
                setQty((m) => ({ ...m, [l.id]: Math.max(0, Math.min(left, v)) }));
              return (
                <div
                  key={l.id}
                  className={cn(
                    "flex flex-wrap items-center gap-3 border-b border-line-soft px-4 py-2.5 last:border-0",
                    left <= 0 && "opacity-50",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{l.name}</div>
                    <div className="num text-xs text-subtle">
                      Đã bán {formatQty(l.soldQty)}
                      {l.byWeight ? ` ${l.unit}` : ""} · {formatMoney(l.payable)}đ
                      {l.refundedQty
                        ? ` · đã hoàn ${formatQty(l.refundedQty)}${l.byWeight ? ` ${l.unit}` : ""}`
                        : ""}
                    </div>
                  </div>
                  {left <= 0 ? (
                    <span className="text-xs font-semibold text-subtle">Đã hoàn hết</span>
                  ) : l.byWeight ? (
                    <label className="flex items-center gap-2 text-sm">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step={0.001}
                        max={left / 1000}
                        value={q ? q / 1000 : ""}
                        placeholder="0"
                        onChange={(e) => set(Math.round(Number(e.target.value || 0) * 1000))}
                        className="h-10 w-[110px] text-right"
                        aria-label={`Số ${l.unit} hoàn của ${l.name}`}
                      />
                      <span className="text-subtle">
                        / {formatQty(left)} {l.unit}
                      </span>
                    </label>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Bớt ${l.name}`}
                        disabled={q <= 0}
                        onClick={() => set(q - 1000)}
                        className="flex h-10 w-10 items-center justify-center rounded-ctl border border-line-2 bg-white disabled:opacity-40"
                      >
                        <Minus size={16} />
                      </button>
                      <span className="num w-14 text-center font-bold" aria-label="Số lượng hoàn">
                        {formatQty(q)}/{formatQty(left)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Thêm ${l.name}`}
                        disabled={q >= left}
                        onClick={() => set(q + 1000)}
                        className="flex h-10 w-10 items-center justify-center rounded-ctl border border-line-2 bg-white disabled:opacity-40"
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  )}
                  <span className="num w-[92px] text-right font-semibold text-danger-700">
                    {q ? `−${formatMoney(amountOf(l.id))}` : ""}
                  </span>
                </div>
              );
            })}
            {basis.surcharges.map((s) => (
              <div
                key={s.id}
                className={cn(
                  "flex items-center gap-3 border-b border-line-soft px-4 py-2.5 last:border-0",
                  s.refunded && "opacity-50",
                )}
              >
                <Checkbox
                  className="flex-1"
                  checked={s.refunded || surcharges.has(s.id)}
                  disabled={s.refunded}
                  onChange={(v) => {
                    const next = new Set(surcharges);
                    if (v) next.add(s.id);
                    else next.delete(s.id);
                    setSurcharges(next);
                  }}
                  label={
                    <span>
                      <b>{s.name}</b>{" "}
                      <span className="num text-xs text-subtle">
                        · {formatMoney(s.payable)}đ{s.refunded ? " · đã hoàn" : ""}
                      </span>
                    </span>
                  }
                />
                <span className="num w-[92px] text-right font-semibold text-danger-700">
                  {surcharges.has(s.id) ? `−${formatMoney(s.payable)}` : ""}
                </span>
              </div>
            ))}
            {rounding ? (
              <div className="num flex justify-between px-4 py-2 text-xs text-subtle">
                <span>Làm tròn (hoàn hết hóa đơn)</span>
                <span>
                  {rounding > 0 ? `−${formatMoney(rounding)}` : `+${formatMoney(-rounding)}`}
                </span>
              </div>
            ) : null}
          </div>
          {calc.error ? <Notice tone="red">{calc.error}</Notice> : null}

          <Field group label="Hoàn bằng" required>
            <Chips
              value={methodId}
              onChange={setMethodId}
              items={basis.methods.map((m) => ({ value: m.id, label: m.name }))}
            />
          </Field>
          {method && method.kind !== "CASH" ? (
            <p className="-mt-2 text-xs text-subtle">
              {method.kind === "CARD"
                ? "Hoàn trên máy POS thẻ; phần mềm chỉ ghi nhận."
                : method.kind === "APP"
                  ? `App trả lại khách và trừ của quán: số phải nhận từ app giảm ở ngày lập phiếu. Qua app còn hoàn được ${formatMoney(basis.appRefundable ?? 0)}đ.`
                  : "Quán tự chuyển trả cho khách; phần mềm chỉ ghi nhận."}
            </p>
          ) : null}
          <Field label="Lý do" required group>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {QUICK_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className={cn(
                      "h-9 rounded-full border px-3 text-[13px] font-semibold",
                      reason === r
                        ? "border-brand-700 bg-brand-50 text-brand-700"
                        : "border-line-2 bg-white hover:bg-sunk",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={200}
                placeholder="Ghi rõ lý do hoàn"
                aria-label="Lý do hoàn tiền"
              />
            </div>
          </Field>
          <Checkbox
            checked={restock}
            onChange={setRestock}
            label="Cộng lại kho cho các món hoàn còn dùng được"
          />
          <Checkbox
            checked={print}
            onChange={setPrint}
            label={
              method?.kind === "CASH"
                ? "In phiếu hoàn và mở két"
                : "In phiếu hoàn cho khách ký nhận"
            }
          />
          {basis.einvoice ? (
            <p className="text-xs leading-relaxed text-subtle">{basis.einvoice}</p>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
