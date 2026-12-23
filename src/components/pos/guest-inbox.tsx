"use client";
import { useConfirm } from "@/components/ui/confirm";
import { BranchPicker } from "@/components/extensions/switcher";
import { OnlineInbox } from "@/components/extensions/online";
import { isAdmin, P } from "@/modules/auth/permissions";
import { useEffect, useRef, useState } from "react";
import { QrCode } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { openSlip } from "@/lib/client/print-slip";
import type { BrowserSlip } from "@/modules/printing/document";
import { toast } from "@/components/ui/toast";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { formatVnd } from "@/lib/format";
import { usePos } from "./pos-app";
import type { Floor } from "./types";
import { creditPlan } from "@/modules/payments/credit-labels";
import type { CreditView, desk } from "@/modules/guest/desk";
const url = "/api/guest-desk";
export function GuestInbox() {
  const ask = useConfirm();
  const { floor, can, kitchenScreen, me } = usePos();
  const { data, reload, error } = useApi<Awaited<ReturnType<typeof desk>>>(url, [
    "tables.changed",
    "credit.changed",
    "order.updated",
  ]);
  const [open, set] = useState(false),
    [busy, wait] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const id = setInterval(reload, 20000);
    return () => clearInterval(id);
  }, [reload]);
  useEffect(() => {
    if (!data) return;
    const known = seen.current;
    if (known) {
      for (const row of data.rows)
        if (!known.has(row.id))
          toast.success(
            row.tableName,
            row.kind === "ORDER"
              ? "Có lượt gọi QR chờ xác nhận"
              : row.kind === "CALL"
                ? "Khách gọi nhân viên"
                : "Khách yêu cầu thanh toán",
          );
      for (const c of data.credits)
        if (!known.has(c.id)) {
          if (c.status === "UNMATCHED")
            toast.info("Tiền về cần xử lý: " + formatVnd(c.amount), c.why ?? c.memo);
          else toast.success("Đã nhận " + formatVnd(c.amount), c.orderCode ?? c.memo);
          if (data.voice && "speechSynthesis" in window) {
            const text = new SpeechSynthesisUtterance("Đã nhận " + c.amount + " đồng");
            text.lang = "vi-VN";
            window.speechSynthesis.speak(text);
          }
        }
    }
    seen.current = new Set([...data.rows, ...data.credits].map((x) => x.id));
  }, [data]);
  const count =
    (data?.rows.length ?? 0) +
    (data?.credits.filter((r) => r.waiting).length ?? 0) +
    (data?.bookings.length ?? 0);
  async function send(body: unknown) {
    if (busy) return;
    wait(true);
    try {
      // Xác nhận khoản tiền về làm đơn thu đủ thì máy chủ trả kèm hóa đơn để in
      openSlip(
        await apiFetch<{ slip?: BrowserSlip | null }>(url, { body, idempotencyKey: newKey() }),
      );
      toast.success("Đã xử lý");
      reload();
    } catch (e) {
      toast.error("Chưa lưu", errorMessage(e));
      reload();
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {isAdmin(me.roleCode) && <BranchPicker />}
      {can(P.ORDER) && <OnlineInbox />}
      <button
        type="button"
        aria-label={"Yêu cầu QR và tiền về" + (count ? ", " + count + " mới" : "")}
        onClick={() => {
          set(true);
          reload();
        }}
        className="relative flex size-10 shrink-0 items-center justify-center rounded-ctl text-ink-2 hover:bg-sunk"
      >
        <QrCode size={21} />
        {!!count && (
          <span className="absolute -right-1 -top-1 rounded-full bg-amber-300 px-1.5 text-xs font-bold text-brand-950">
            {count}
          </span>
        )}
      </button>
      {open && (
        <Dialog open size="lg" title="Yêu cầu QR và tiền về" onClose={() => set(false)}>
          <div className="space-y-4 text-ink">
            {error && <p role="alert">{error}</p>}
            {!count && !error && <p className="text-subtle">Không có yêu cầu đang chờ.</p>}
            {data?.rows.map((r) => (
              <form
                className="space-y-3 rounded-xl border border-line p-4"
                key={r.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void send({
                    op: "decide",
                    id: r.id,
                    reasons: r.lines.map((_, i) => f.get("r" + i) || null),
                  });
                }}
              >
                <h3 className="font-bold">
                  {r.tableName} ·{" "}
                  {r.kind === "CALL"
                    ? "Gọi nhân viên"
                    : r.kind === "BILL"
                      ? "Yêu cầu thanh toán"
                      : "Chờ xác nhận tại bàn"}{" "}
                  · {new Date(r.created).toLocaleTimeString("vi-VN")}
                </h3>
                {r.lines.map((l, i) => (
                  <div key={i} className="flex items-center justify-between gap-3">
                    <div>
                      {l.quantity} × {l.name}
                      <p className="text-sm text-subtle">{l.note}</p>
                    </div>
                    <Select className="max-w-48" name={"r" + i} aria-label={"Xử lý " + l.name}>
                      <option value="">Giữ món</option>
                      {[
                        "Khách đổi ý",
                        "Khách không gọi",
                        "Đã hết món",
                        "Bàn đã đổi đơn",
                        "Trùng yêu cầu",
                        "Giá món đã đổi",
                      ].map((t) => (
                        <option key={t} value={t}>
                          Bỏ · {t}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
                <Button type="submit" variant="primary" disabled={busy}>
                  {r.kind === "ORDER"
                    ? kitchenScreen
                      ? "Xác nhận và gửi bếp"
                      : "Xác nhận và chốt món"
                    : "Đã xử lý"}
                </Button>
              </form>
            ))}
            {data?.bookings.map((b) => (
              <form
                key={b.id}
                className="space-y-3 rounded-xl border border-line p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send({
                    op: "booking",
                    id: b.id,
                    tableId: new FormData(e.currentTarget).get("table"),
                  });
                }}
              >
                <h3 className="font-bold">
                  Đặt bàn · {b.name} · {b.phone}
                </h3>
                <p>
                  {b.guests} người · {new Date(b.startAt).toLocaleString("vi-VN")} · {b.note}
                </p>
                <Select required name="table" aria-label="Bàn đặt">
                  <option value="">Chọn bàn trong 2 giờ</option>
                  {floor.tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.seats} chỗ
                    </option>
                  ))}
                </Select>
                <div className="flex gap-2">
                  <Button variant="primary" type="submit" disabled={busy}>
                    Xác nhận đặt bàn
                  </Button>
                  <Button
                    variant="danger"
                    onClick={async () => {
                      if (
                        await ask({
                          title: "Từ chối đặt bàn?",
                          message: `${b.name} · ${b.guests} người · ${new Date(b.startAt).toLocaleString("vi-VN")}`,
                          action: "Từ chối",
                          danger: true,
                        })
                      )
                        void send({ op: "booking", id: b.id, tableId: null });
                    }}
                  >
                    Từ chối
                  </Button>
                </div>
              </form>
            ))}
            {!!data?.credits.length && <h3 className="font-semibold">Tiền chuyển khoản đã về</h3>}
            {data?.credits.map((c) => (
              <CreditRow key={c.id} credit={c} orders={floor.orders} busy={busy} send={send} />
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}

const CLOSE_REASONS = [
  "Đã trả lại tiền cho khách",
  "Khách chuyển nhầm, chờ trả lại",
  "Không phải tiền bán hàng",
];

/** Một khoản tiền về: ghi vào đơn, đối chiếu với khoản đã thu tay, hoặc đóng lại kèm lý do. */
function CreditRow({
  credit: c,
  orders,
  busy,
  send,
}: {
  credit: CreditView;
  orders: Floor["orders"];
  busy: boolean;
  send: (body: unknown) => Promise<void>;
}) {
  const ask = useConfirm();
  const open = orders
    .filter((o) => !o.appOrderCode && o.amountDue > 0)
    .sort((a, b) => Number(b.amountDue === c.amount) - Number(a.amountDue === c.amount));
  const [picked, setPicked] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState("");
  const orderId = picked ?? (open.some((o) => o.id === c.orderId) ? c.orderId! : "");
  const order = open.find((o) => o.id === orderId);
  const plan = order ? creditPlan(c.amount, order.amountDue) : null;
  const extra = c.status === "PAID" && c.applied != null ? c.amount - c.applied : 0;
  return (
    <div className="space-y-2 rounded-xl border border-line p-4" data-testid="khoan-tien-ve">
      <div>
        <p className="font-semibold">
          {formatVnd(c.amount)} ·{" "}
          {c.status === "PAID"
            ? `Đã ghi thu${c.orderCode ? ` vào ${c.orderCode}` : ""}`
            : c.status === "CLOSED"
              ? "Đã đóng"
              : c.status === "MATCHED"
                ? `Đủ tiền ${c.orderCode ?? ""}, chờ ghi thu`
                : "Chưa khớp"}
        </p>
        {c.why ? <p className="text-sm text-ink-2">{c.why}</p> : null}
        {extra > 0 ? (
          <p className="text-sm font-semibold text-gold-900">
            Khách chuyển thừa {formatVnd(extra)}, quán trả lại khách
          </p>
        ) : null}
        <p className="text-sm text-subtle wrap-anywhere">
          {new Date(c.at).toLocaleTimeString("vi-VN")} · {c.memo || "Không có nội dung"}
          {c.bankRef ? ` · mã giao dịch ${c.bankRef}` : ""}
        </p>
      </div>
      {c.waiting && c.linkable ? (
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => void send({ op: "creditLink", id: c.id })}
        >
          Đúng khoản đã thu{c.orderCode ? ` của ${c.orderCode}` : ""}
        </Button>
      ) : null}
      {c.waiting ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!order || !plan) return;
            if (
              await ask({
                title: "Xác nhận ghi thu?",
                message: `Ghi thu ${formatVnd(plan.collect)} vào đơn ${order.code}. ${plan.result}`,
                action: "Xác nhận thu",
              })
            )
              void send({ op: "credit", id: c.id, orderId, collect: plan.collect });
          }}
        >
          <Select
            required
            aria-label="Đơn nhận tiền"
            name="order"
            className="min-w-48 flex-1"
            value={orderId}
            onChange={(e) => setPicked(e.target.value)}
          >
            <option value="">Chọn đơn nhận khoản này</option>
            {open.map((o) => (
              <option key={o.id} value={o.id}>
                {o.code} · còn phải thu {formatVnd(o.amountDue)}
              </option>
            ))}
          </Select>
          <Button variant={c.linkable ? "soft" : "primary"} disabled={busy} type="submit">
            Xác nhận thu
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setClosing(!closing)}>
            Không thuộc đơn nào
          </Button>
        </form>
      ) : null}
      {c.waiting && closing ? (
        <form
          className="flex flex-wrap gap-2 rounded-xl bg-soft p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send({ op: "creditClose", id: c.id, reason: reason.trim() });
          }}
        >
          <Input
            required
            minLength={3}
            maxLength={255}
            list={"ly-do-" + c.id}
            aria-label="Lý do đóng khoản này"
            placeholder="Lý do, ví dụ đã trả lại tiền cho khách"
            className="min-w-48 flex-1"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <datalist id={"ly-do-" + c.id}>
            {CLOSE_REASONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
          <Button type="submit" variant="danger" disabled={busy || reason.trim().length < 3}>
            Đóng khoản này
          </Button>
        </form>
      ) : null}
    </div>
  );
}
