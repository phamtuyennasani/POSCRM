"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Field, Select } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { formatVnd as fmt } from "@/lib/format";
import { Lookup, type Hit } from "@/components/crm/find-customer";
import { Chip, Num } from "@/components/crm/common";
import type { accountInfo } from "@/modules/crm/accounts";
import type { Choice } from "@/modules/crm/discounts";
import { usePos } from "./pos-app";
import type { OrderView, PosSetup } from "./types";
export type Credit = { kind: "POINTS" | "DEBT" | "PREPAID"; cardId?: string };
type Account = Awaited<ReturnType<typeof accountInfo>>;
type Action = Credit["kind"] | "SELL" | "TOPUP" | "REPAY";
const labels = {
  POINTS: "Dùng điểm",
  DEBT: "Ghi nợ",
  PREPAID: "Thẻ trả trước",
  SELL: "Bán thẻ",
  TOPUP: "Nạp thẻ",
  REPAY: "Thu nợ",
};
export function counterLabel({ debt, prepaid }: PosSetup["wallet"]) {
  if (debt && prepaid) return "Thu nợ, thẻ trả trước";
  if (debt) return "Thu nợ";
  return prepaid ? "Thẻ trả trước" : "";
}

export function Wallet({
  order,
  close,
  onPay,
}: {
  order?: OrderView;
  close: () => void;
  onPay?: (c: Credit, amount: number) => Promise<boolean>;
}) {
  const {
    reloadShift,
    setup: { wallet },
  } = usePos();
  const actions: Action[] = order ? ["POINTS"] : [];
  if (wallet.debt) actions.push(order ? "DEBT" : "REPAY");
  if (wallet.prepaid) {
    if (order) actions.push("PREPAID");
    else actions.push("SELL", "TOPUP");
  }
  const [c, choose] = useState<Hit | null>(order?.customer ?? null),
    [account, set] = useState<Account | null>(null),
    [selected, pick] = useState<Action | null>(null),
    [entered, change] = useState<number | null>(null),
    [code, enter] = useState(""),
    [busy, wait] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    if (!c) return;
    const ac = new AbortController();
    apiFetch<Account>("/api/pos/crm?id=" + c.id, { signal: ac.signal })
      .then((info) => {
        if (!ac.signal.aborted) set(info);
      })
      .catch((e) => {
        if (!ac.signal.aborted) toast.error("Chưa lấy được số dư", errorMessage(e));
      });
    return () => ac.abort();
  }, [c]);
  const kind =
    actions.length === 1 ? actions[0] : selected && actions.includes(selected) ? selected : null;
  const p = account?.policy;
  const card = account?.cards.find((m) => m.code === code);
  const remaining = order?.depositInfo.due ?? 0;
  const used =
    order?.payments.filter((m) => m.kind === "POINTS").reduce((s, m) => s + m.amount, 0) ?? 0;
  const maxPoints =
    account && order && p?.enabled
      ? Math.max(
          0,
          Math.min(
            account.points,
            Math.floor(
              Math.min(remaining, Math.floor((order.totals.total * p.maxPercent) / 100) - used) /
                p.redeemValue,
            ),
          ),
        )
      : 0;
  function suggestedAmount() {
    if (kind === "POINTS") return maxPoints;
    if (kind === "REPAY") return account?.debt ?? 0;
    if (kind === "DEBT" && account)
      return Math.min(remaining, Math.max(0, account.limit - account.debt));
    if (kind === "PREPAID") return Math.min(remaining, card?.balance ?? 0);
    return 0;
  }
  const amount = entered ?? suggestedAmount();
  function switchTo(k: Action) {
    pick(k);
    enter(k === "PREPAID" || k === "TOPUP" ? (account?.cards[0]?.code ?? "") : "");
    change(null);
  }
  async function apply() {
    if (!kind || !c || !p || lock.current) return;
    lock.current = true;
    wait(true);
    try {
      if (kind === "SELL" || kind === "REPAY" || kind === "TOPUP") {
        const r = await apiFetch<{ code: string }>("/api/pos/crm", {
          body: { customerId: c.id, kind, amount, code },
          idempotencyKey: newKey("wallet"),
        });
        toast.success("Đã lập phiếu thu " + r.code, fmt(amount));
        await reloadShift();
        close();
      } else if (
        await onPay?.(
          { kind, cardId: card?.id },
          kind === "POINTS" ? amount * p.redeemValue : amount,
        )
      )
        close();
    } catch (e) {
      toast.error("Chưa ghi nhận được", errorMessage(e));
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  if (!actions.length) return null;
  return (
    <Dialog
      open
      title={
        order
          ? actions.length === 1
            ? "Dùng điểm"
            : "Thanh toán bằng quyền lợi của khách"
          : counterLabel(wallet)
      }
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Đóng</Button>
          {kind && p && (kind !== "POINTS" || p.enabled) && (
            <Button
              variant="primary"
              loading={busy}
              disabled={
                amount <= 0 || (kind === "POINTS" && (amount < p.minPoints || amount > maxPoints))
              }
              onClick={apply}
            >
              {order
                ? labels[kind] +
                  " · " +
                  fmt(kind === "POINTS" && p ? amount * p.redeemValue : amount)
                : "Đã nhận tiền mặt · " + fmt(amount)}
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-4">
        {!order && (
          <Lookup
            value={c}
            set={(v) => {
              choose(v);
              pick(null);
              change(null);
              enter("");
              set(null);
            }}
          />
        )}
        {account && p && (
          <>
            <div className="grid gap-1 rounded-xl bg-brand-50 p-4 text-sm">
              <b>
                {account.name} · {account.tier?.name ?? "Thành viên"}
              </b>
              <span>
                {account.points} điểm
                {wallet.debt && (
                  <>
                    {" "}
                    · Nợ {fmt(account.debt)} / {fmt(account.limit)}
                  </>
                )}
              </span>
              {account.pointsToRecover > 0 && (
                <span>Chờ thu hồi {account.pointsToRecover} điểm từ lần tích sau</span>
              )}
              {wallet.prepaid &&
                account.cards.map((k) => (
                  <span key={k.id}>
                    Thẻ {k.code} · {fmt(k.balance)}
                  </span>
                ))}
            </div>
            {actions.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {actions.map((k) => (
                  <Chip key={k} active={kind === k} onClick={() => switchTo(k)}>
                    {labels[k]}
                  </Chip>
                ))}
              </div>
            )}
            {kind === "POINTS" && (
              <p className="text-sm">
                {p.enabled
                  ? "1 điểm = " +
                    fmt(p.redeemValue) +
                    " · tối thiểu " +
                    p.minPoints +
                    " điểm · dùng được " +
                    maxPoints +
                    " điểm"
                  : "Quán chưa bật tích và đổi điểm"}
              </p>
            )}
            {kind === "DEBT" && (
              <p className="text-sm">
                Có thể ghi nợ thêm {fmt(Math.max(0, account.limit - account.debt))}
              </p>
            )}
            {kind === "SELL" && (
              <Field label="Mã thẻ mới">
                <Input value={code} onChange={(e) => enter(e.target.value.toUpperCase())} />
              </Field>
            )}
            {(kind === "TOPUP" || kind === "PREPAID") && (
              <Field label="Chọn thẻ">
                <Select
                  value={code}
                  onChange={(e) => {
                    enter(e.target.value);
                    change(null);
                  }}
                >
                  {!account.cards.length && <option value="">Khách chưa có thẻ</option>}
                  {account.cards.map((x) => (
                    <option key={x.id} value={x.code}>
                      {x.code} · {fmt(x.balance)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {kind && (kind !== "POINTS" || p.enabled) && (
              <Num
                label={kind === "POINTS" ? "Số điểm sử dụng" : "Số tiền (đ)"}
                value={amount}
                set={change}
              />
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
export function Deals({ order, close }: { order: OrderView; close: () => void }) {
  const { mutate, catalog } = usePos();
  const b = order.benefits;
  const [code, enter] = useState(b?.choice.code ?? ""),
    [gift, choose] = useState<string | null>(b?.choice.gift ?? null),
    [selected, pick] = useState<string[] | null>(b?.choice.selected ?? null),
    [busy, wait] = useState(false);
  const choices = b?.matches ?? [];
  const apply = async (choice: Choice, addGift?: string) => {
    wait(true);
    const r = await mutate((cur) =>
      apiFetch("/api/pos/crm?promo", {
        body: { orderId: cur.id, version: cur.version, choice, addGift },
      }),
    );
    wait(false);
    if (r) {
      toast.success("Đã cập nhật ưu đãi");
      close();
    }
  };
  return (
    <Dialog
      open
      onClose={close}
      title="Khuyến mại và mã giảm giá"
      footer={
        <>
          <Button onClick={() => apply({ code: "", selected: [], gift: null })} disabled={busy}>
            Bỏ khuyến mại
          </Button>
          <Button variant="primary" loading={busy} onClick={() => apply({ selected, code, gift })}>
            Áp dụng
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Mã khuyến mại">
          <Input
            value={code}
            placeholder="Nhập mã khách cung cấp"
            onChange={(e) => enter(e.target.value.toUpperCase())}
          />
        </Field>
        <div className="flex gap-2">
          <Chip active={selected === null} onClick={() => pick(null)}>
            Tự áp dụng
          </Chip>
          <Chip active={selected !== null} onClick={() => pick([])}>
            Tự chọn
          </Chip>
        </div>
        {choices.map((m) => (
          <div key={m.id} className="rounded-xl border border-line p-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={selected === null ? m.applied : selected.includes(m.id)}
                onChange={(e) => {
                  const ids = selected ?? choices.filter((x) => x.applied).map((x) => x.id);
                  pick(e.target.checked ? [...ids, m.id] : ids.filter((v) => v !== m.id));
                  if (!e.target.checked && m.codeId) enter("");
                }}
              />
              <b className="flex-1">{m.name}</b>
              <span>{fmt(m.amount)}</span>
            </label>
            {m.reason && <p className="mt-1 text-xs text-gold-900">{m.reason}</p>}
            {!!m.giftIds.length && (
              <>
                <Field label="Chọn món hưởng ưu đãi">
                  <Select value={gift ?? ""} onChange={(e) => choose(e.target.value || null)}>
                    <option value="">Theo món trên đơn</option>
                    {catalog.products
                      .filter((p) => m.giftIds.includes(p.id))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </Select>
                </Field>
                {gift && m.giftIds.includes(gift) && (
                  <>
                    <p className="my-1 text-xs text-muted">
                      Đổi ưu đãi giữ nguyên các món đã gọi. Kiểm tra đơn trước khi thu.
                    </p>
                    <Button
                      disabled={busy}
                      size="sm"
                      onClick={() =>
                        apply(
                          {
                            code,
                            gift,
                            selected: selected ? [...new Set([...selected, m.id])] : null,
                          },
                          m.id,
                        )
                      }
                    >
                      Thêm phần còn thiếu vào đơn
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        ))}
        {!choices.length && (
          <p className="text-sm text-muted">
            Chưa có chương trình tự động khớp đơn. Nhập mã hoặc bấm Áp dụng để tính lại.
          </p>
        )}
      </div>
    </Dialog>
  );
}
