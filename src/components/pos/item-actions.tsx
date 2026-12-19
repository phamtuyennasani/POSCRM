"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { useApproval } from "@/components/auth/approval";
import { apiFetch } from "@/lib/client/api";
import { formatMoney, formatQty } from "@/lib/format";
import { cn } from "@/lib/cn";
import { P } from "@/modules/auth/permissions";
import { useOrderTitle, usePos } from "./pos-app";
import type { OrderLine } from "./types";

const qtyText = (n: number) => formatQty(Math.round(n * 1000));

function Card({
  title,
  text,
  onClick,
  danger,
  disabled,
}: {
  title: string;
  text: string;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "rounded-[14px] border px-4 py-3 text-left disabled:opacity-45",
        danger
          ? "border-danger-100 bg-danger-50/50 hover:bg-danger-50"
          : "border-line-2 hover:bg-sunk",
      )}
    >
      <span className={cn("block text-[16px] font-bold", danger && "text-danger-700")}>
        {title}
      </span>
      <span className="block text-[13px] text-subtle">{text}</span>
    </button>
  );
}

// Thao tác trên món đã gửi bếp (1A.4.15 đến 1A.4.21)
export function ActionsDialog({ line, onClose }: { line: OrderLine; onClose: () => void }) {
  const { setDialog, patchItem, mutate } = usePos();
  const title = useOrderTitle();
  const sentAt = line.sentAt
    ? new Date(line.sentAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    : "";
  const run = async (fn: () => Promise<boolean | unknown>) => {
    const ok = await fn();
    if (ok) onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Thao tác trên món"
      description={`${qtyText(line.quantity)} × ${line.name} · ${formatMoney(line.amount)} · ${title}${sentAt ? ` · gửi bếp ${sentAt}` : ""}`}
    >
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Card
          danger
          title="Hủy món"
          text="Đã gửi bếp · cần lý do và quyền"
          onClick={() => setDialog({ kind: "cancel-item", line })}
        />
        <Card
          title="Giảm giá món · sửa giá"
          text={
            line.discount
              ? `Đang giảm ${formatMoney(line.discount)}${line.discountReason ? ` · ${line.discountReason}` : ""}`
              : "Theo quyền, quá hạn mức cần PIN"
          }
          onClick={() => setDialog({ kind: "item-discount", line })}
        />
        <Card
          title="Kiểm đồ · khách trả lại"
          text={
            line.byWeight || line.children.length
              ? "Món theo cân, combo không kiểm đồ được"
              : "Tính lại tiền trước khi thanh toán"
          }
          disabled={line.byWeight || line.children.length > 0}
          onClick={() => setDialog({ kind: "return", line })}
        />
        <Card
          title="Đã ra món"
          text={line.status === "SERVED" ? "Món này đã ra hết" : "Đánh dấu đã mang ra cho khách"}
          disabled={line.status === "SERVED"}
          onClick={() =>
            void run(() =>
              mutate(
                (o) =>
                  apiFetch(`/api/orders/${o.id}/items/${line.id}/serve`, {
                    body: { version: o.version },
                  }),
                { ok: "Đã đánh dấu ra món" },
              ),
            )
          }
        />
        <Card
          title="Nhắc bếp"
          text="In phiếu nhắc món làm lâu"
          disabled={!["SENT", "PREPARING"].includes(line.status)}
          onClick={() =>
            void run(() =>
              mutate(
                (o) =>
                  apiFetch(`/api/orders/${o.id}/remind`, {
                    body: { itemIds: [line.id, ...line.children.map((c) => c.id)] },
                  }),
                {
                  ok: "Đã gửi phiếu nhắc bếp",
                },
              ),
            )
          }
        />
        <Card
          title={line.priority ? "Bỏ đánh dấu ưu tiên" : "Đánh dấu ưu tiên"}
          text="Bếp làm trước, có dấu ★"
          onClick={() => void run(() => patchItem(line, { priority: !line.priority }))}
        />
        <Card
          title={line.takeaway ? "Bỏ đánh dấu mang về" : "Đánh dấu mang về"}
          text="Món này đóng gói riêng"
          onClick={() => void run(() => patchItem(line, { takeaway: !line.takeaway }))}
        />
        {line.byWeight ? (
          <Card
            title="Nhập cân"
            text="Sửa số cân thực tế"
            onClick={() => setDialog({ kind: "weight", line })}
          />
        ) : null}
      </div>
    </Dialog>
  );
}

export function ReasonPicker({
  kind,
  value,
  onChange,
}: {
  kind: "ITEM" | "ORDER" | "DISCOUNT";
  value: string;
  onChange: (v: string) => void;
}) {
  const { setup } = usePos();
  const reasons = setup.cancelReasons.filter((r) => r.kind === kind).map((r) => r.text);
  const custom = !reasons.includes(value);
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-2">
        {reasons.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={value === r}
            onClick={() => onChange(r)}
            className={cn(
              "h-11 rounded-full border px-4 text-[15px] font-semibold",
              value === r
                ? "border-brand-950 bg-brand-950 text-white"
                : "border-line-2 bg-white hover:bg-sunk",
            )}
          >
            {r}
          </button>
        ))}
      </div>
      <Input
        value={custom ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={reasons.length ? "Lý do khác…" : "Nhập lý do…"}
        maxLength={255}
        aria-label="Lý do khác"
      />
    </div>
  );
}

// Hủy món đã gửi bếp: bắt buộc lý do; thu ngân cần quản lý nhập PIN (1A.4.15)
export function CancelItemDialog({ line, onClose }: { line: OrderLine; onClose: () => void }) {
  const { mutate, me } = usePos();
  const withApproval = useApproval();
  const max = line.quantity - line.returnedQty;
  const whole = line.byWeight || line.children.length > 0;
  const [qty, setQty] = useState(max);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    const r = await mutate(
      (o) =>
        withApproval(
          { permission: P.VOID_DISCOUNT, what: "hủy món đã gửi bếp", userName: me.name },
          (approval) =>
            apiFetch(`/api/orders/${o.id}/items/${line.id}/cancel`, {
              body: {
                version: o.version,
                reason: reason.trim(),
                quantity: whole || qty === max ? undefined : qty,
              },
              approval,
            }),
        ),
      { ok: "Đã hủy món, bếp nhận phiếu hủy" },
    );
    setBusy(false);
    if (r) onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={`Hủy ${line.name}`}
      description="Bếp nhận phiếu hủy; thao tác được ghi vào nhật ký"
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Không hủy
          </Button>
          <Button
            size="lg"
            variant="danger-solid"
            disabled={!reason.trim()}
            loading={busy}
            onClick={() => void submit()}
            data-testid="xac-nhan-huy-mon"
          >
            Hủy {whole ? "" : `${qtyText(qty)} `}món
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!whole && max > 1 ? (
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold">Số lượng hủy</span>
            <div className="flex h-11 items-center rounded-[12px] border border-line-2">
              <button
                type="button"
                className="h-full w-11 text-xl"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label="Bớt"
              >
                −
              </button>
              <span className="num w-10 text-center text-lg font-bold">{qtyText(qty)}</span>
              <button
                type="button"
                className="h-full w-11 text-xl"
                onClick={() => setQty((q) => Math.min(max, q + 1))}
                aria-label="Thêm"
              >
                +
              </button>
            </div>
            <span className="text-sm text-subtle">/ {qtyText(max)}</span>
          </div>
        ) : null}
        <div>
          <div className="mb-2 text-sm font-semibold">Lý do hủy</div>
          <ReasonPicker kind="ITEM" value={reason} onChange={setReason} />
        </div>
      </div>
    </Dialog>
  );
}

// Kiểm đồ: khách trả lại trước khi thanh toán (1A.4.19)
export function ReturnDialog({ line, onClose }: { line: OrderLine; onClose: () => void }) {
  const { mutate } = usePos();
  const max = line.quantity - line.returnedQty;
  const [qty, setQty] = useState(1);
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    const r = await mutate(
      (o) =>
        apiFetch(`/api/orders/${o.id}/items/${line.id}/return`, {
          body: { version: o.version, quantity: qty, reason: reason.trim() || null, restock },
        }),
      { ok: `Đã trừ ${qtyText(qty)} ${line.unit} ${line.name}` },
    );
    setBusy(false);
    if (r) onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Kiểm đồ · ${line.name}`}
      description={`Đang tính ${qtyText(max)} ${line.unit}; số trả lại được trừ khỏi tiền`}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Đóng
          </Button>
          <Button size="lg" variant="primary" loading={busy} onClick={() => void submit()}>
            Trả lại {qtyText(qty)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            className="h-14 w-14 rounded-[14px] border border-line-2 text-2xl"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            aria-label="Bớt"
          >
            −
          </button>
          <span className="num w-16 text-center text-4xl font-bold">{qty}</span>
          <button
            type="button"
            className="h-14 w-14 rounded-[14px] border border-line-2 text-2xl"
            onClick={() => setQty((q) => Math.min(Math.floor(max), q + 1))}
            aria-label="Thêm"
          >
            +
          </button>
        </div>
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ghi chú, ví dụ: khách không mở"
          maxLength={255}
        />
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
          Nhập lại kho nếu hàng còn dùng được
        </label>
      </div>
    </Dialog>
  );
}

// Hủy đơn chưa thanh toán (1A.4.17)
export function CancelOrderDialog({ onClose }: { onClose: () => void }) {
  const { order, mutate, me } = usePos();
  const withApproval = useApproval();
  const title = useOrderTitle();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!order) return null;
  const sent = order.items.filter((i) =>
    ["SENT", "PREPARING", "READY", "SERVED"].includes(i.status),
  ).length;
  async function submit() {
    setBusy(true);
    const r = await mutate(
      (o) =>
        withApproval(
          { permission: P.VOID_DISCOUNT, what: "hủy đơn đã gửi bếp", userName: me.name },
          (approval) =>
            apiFetch(`/api/orders/${o.id}/cancel`, {
              body: { version: o.version, reason: reason.trim() },
              approval,
            }),
        ),
      { ok: "Đã hủy đơn" },
    );
    setBusy(false);
    if (r) onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={`Hủy đơn ${title} · ${formatMoney(order.totals.total)}đ`}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Không hủy
          </Button>
          <Button
            size="lg"
            variant="danger-solid"
            disabled={!reason.trim()}
            loading={busy}
            onClick={() => void submit()}
            data-testid="xac-nhan-huy-don"
          >
            {sent ? "Hủy đơn · cần duyệt" : "Hủy đơn"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <ReasonPicker kind="ORDER" value={reason} onChange={setReason} />
        <p className="text-[13px] text-subtle">
          {sent
            ? `${sent} món đã gửi bếp sẽ có phiếu hủy · cần quyền hủy món hoặc PIN quản lý · ghi nhật ký`
            : "Đơn chưa gửi bếp món nào · bàn trở về trống · ghi nhật ký"}
        </p>
      </div>
    </Dialog>
  );
}
