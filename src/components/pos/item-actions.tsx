"use client";

import { useState } from "react";
import {
  BadgePercent,
  Bell,
  ChevronRight,
  CircleCheck,
  CircleX,
  Scale,
  ShoppingBag,
  Star,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { ServeButton } from "@/components/ui/serve-button";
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

/** Số khách trả lại được: đồ lấy trực tiếp thì phần còn tính tiền, món qua bếp chỉ phần đã mang ra. */
const returnable = (l: OrderLine) =>
  Math.floor((l.directServe ? l.quantity : l.servedQty) - l.returnedQty);

type LineCommand = {
  key: string;
  icon: LucideIcon;
  title: string;
  label: string;
  detail: string;
  invoke: () => void | Promise<unknown>;
  pressed?: boolean;
  danger?: boolean;
};

// Cùng điều kiện, quyền và xử lý cho nút tại dòng và danh sách có giải thích.
export function LineActions({ line, onClose }: { line: OrderLine; onClose?: () => void }) {
  const { setDialog, patchItem, mutate, serveItem } = usePos();
  const [busy, setBusy] = useState(false);
  const returned = line.returnedQty >= line.quantity;
  const waiting = !line.manualServe && ["SENT", "PREPARING"].includes(line.status);
  const actions: LineCommand[] = [];

  if ((line.pendingWeight || line.byWeight) && !returned) {
    actions.push({
      key: "weight",
      icon: Scale,
      title: "Nhập cân",
      label: "Nhập cân",
      detail: "Nhập số cân thực tế",
      invoke: () => setDialog({ kind: "weight", line }),
    });
  }
  if (!line.pendingWeight && !returned) {
    if (waiting && !line.directServe) {
      actions.push({
        key: "remind",
        icon: Bell,
        title: "Nhắc bếp",
        label: "Nhắc bếp",
        detail: "Nhắc bếp làm món này",
        invoke: () =>
          mutate(
            (o) =>
              apiFetch(`/api/orders/${o.id}/remind`, {
                body: { itemIds: [line.id, ...line.children.map((c) => c.id)] },
              }),
            { ok: "Đã nhắc bếp" },
          ),
      });
    }
    if (["SENT", "PREPARING", "READY"].includes(line.status)) {
      actions.push({
        key: "serve",
        icon: CircleCheck,
        title: "Đã mang ra",
        label: waiting ? "Đã ra" : "Đã mang ra",
        detail: waiting
          ? "Xác nhận khách đã nhận món trước khi bếp báo xong"
          : "Xác nhận khách đã nhận món",
        invoke: () => serveItem(line.id),
      });
    }
    actions.push({
      key: "price",
      icon: BadgePercent,
      title: "Giảm giá món · sửa giá",
      label: "Giá",
      detail: line.discount
        ? `Đang giảm ${formatMoney(line.discount)}${line.discountReason ? " · " + line.discountReason : ""}`
        : "Cần quản lý duyệt nếu vượt hạn mức",
      invoke: () => setDialog({ kind: "item-discount", line }),
    });
    if (!line.byWeight && !line.children.length && returnable(line) >= 1) {
      actions.push({
        key: "return",
        icon: Undo2,
        title: "Kiểm đồ · khách trả lại",
        label: "Trả lại",
        detail: line.directServe
          ? "Trừ số lượng khách trả và chọn nhập lại kho"
          : "Món đã mang ra. Cần lý do và quyền hủy món",
        invoke: () => setDialog({ kind: "return", line }),
      });
    }
    actions.push(
      {
        key: "priority",
        icon: Star,
        title: line.priority ? "Bỏ đánh dấu ưu tiên" : "Đánh dấu ưu tiên",
        label: "Ưu tiên",
        detail: line.priority ? "Bỏ dấu sao trên món" : "Đánh dấu sao để làm trước",
        pressed: line.priority,
        invoke: () => patchItem(line, { priority: !line.priority }),
      },
      {
        key: "takeaway",
        icon: ShoppingBag,
        title: line.takeaway ? "Bỏ đánh dấu mang về" : "Đánh dấu mang về",
        label: "Mang về",
        detail: line.takeaway ? "Bỏ yêu cầu đóng gói" : "Đóng gói riêng món này",
        pressed: line.takeaway,
        invoke: () => patchItem(line, { takeaway: !line.takeaway }),
      },
      {
        key: "cancel",
        icon: CircleX,
        title: "Hủy món",
        label: "Hủy",
        detail: "Chọn lý do và xác nhận quyền hủy món",
        danger: true,
        invoke: () => setDialog({ kind: "cancel-item", line }),
      },
    );
  }

  async function run(action: LineCommand) {
    if (busy) return;
    setBusy(true);
    try {
      // Các lệnh mở hộp thoại chuyển bước ngay, chỉ đóng sau khi lưu thành công.
      if (await action.invoke()) onClose?.();
    } finally {
      setBusy(false);
    }
  }

  if (returned)
    return onClose ? <p className="text-sm text-subtle">Khách đã trả hết món này.</p> : null;
  return (
    <div
      role="group"
      aria-label={`Tác vụ cho ${line.name}`}
      className={onClose ? "divide-y divide-line-soft" : "line-tools"}
    >
      {actions.map((action) => {
        const { key, icon: Icon, title, label, detail, pressed, danger } = action;
        const click = () => void run(action);
        if (onClose)
          return (
            <button
              key={key}
              type="button"
              onClick={click}
              disabled={busy}
              aria-pressed={pressed}
              className="flex w-full items-center gap-3 px-2 py-3 text-left hover:bg-soft disabled:opacity-60"
            >
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-ctl",
                  danger
                    ? "bg-danger-50 text-danger-700"
                    : pressed || key === "serve"
                      ? "bg-brand-50 text-brand-700"
                      : "bg-sunk text-muted",
                )}
              >
                <Icon size={19} aria-hidden />
              </span>
              <span className="flex-1">
                <span
                  className={cn("block text-[15px] font-semibold", danger && "text-danger-700")}
                >
                  {title}
                </span>
                <span className="mt-0.5 block text-[13px] text-subtle">{detail}</span>
              </span>
              {pressed !== undefined ? (
                <span
                  className={cn(
                    "text-[13px] font-medium",
                    pressed ? "text-brand-700" : "text-subtle",
                  )}
                >
                  {pressed ? "Đang bật" : "Đang tắt"}
                </span>
              ) : ["cancel", "price", "return", "weight"].includes(key) ? (
                <ChevronRight size={16} className="text-subtle" />
              ) : null}
            </button>
          );
        if (key === "serve" && !waiting)
          return (
            <ServeButton
              key={key}
              className="min-w-20 flex-[1.5_1_auto] flex-col gap-0.5 rounded-lg border-0 px-1 py-0.5 text-xs leading-tight text-brand-700"
              onClick={click}
              disabled={busy}
              aria-label={`Đã mang ra ${line.name}`}
            />
          );
        return (
          <button
            key={key}
            type="button"
            disabled={busy}
            onClick={click}
            aria-pressed={pressed}
            aria-label={`${label} ${line.name}`}
            title={title}
            className={cn(
              "line-tool",
              danger && "text-subtle hover:bg-danger-50 hover:text-danger-700",
              (key === "remind" || key === "weight") && "font-semibold text-brand-700",
            )}
          >
            <Icon size={16} aria-hidden />
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function ActionsDialog({
  line: initial,
  onClose,
}: {
  line: OrderLine;
  onClose: () => void;
}) {
  const { order } = usePos();
  const line = order?.items.find((i) => i.id === initial.id) ?? initial;
  const title = useOrderTitle();
  const sentAt = line.sentAt
    ? new Date(line.sentAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    : "";
  return (
    <Dialog
      open
      onClose={onClose}
      title="Thao tác trên món"
      description={`${qtyText(line.quantity)} × ${line.name} · ${formatMoney(line.amount)}đ · ${title}${sentAt ? ` · ${line.directServe || line.manualServe ? "xác nhận" : "gửi bếp"} ${sentAt}` : ""}`}
    >
      <LineActions line={line} onClose={onClose} />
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
  const { mutate, me, kitchenPrint } = usePos();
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
          { permission: P.VOID_DISCOUNT, what: "hủy món đã chốt", userName: me.name },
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
      { ok: line.manualServe || !kitchenPrint ? "Đã hủy món" : "Đã hủy món, bếp nhận phiếu hủy" },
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
      description={
        !kitchenPrint
          ? "Hệ thống sẽ ghi lại lý do hủy. Quán đang tắt in phiếu bếp."
          : line.manualServe
            ? "Hệ thống sẽ ghi lại lý do hủy và in phiếu hủy nếu khu chế biến có máy in."
            : line.directServe
              ? "Hủy món lấy trực tiếp. Hệ thống sẽ ghi lại lý do hủy."
              : "Bếp nhận phiếu hủy. Hệ thống sẽ ghi lại lý do hủy."
      }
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
  const { mutate, me } = usePos();
  const withApproval = useApproval();
  const max = returnable(line);
  const viaKitchen = !line.directServe;
  const [qty, setQty] = useState(1);
  const [restock, setRestock] = useState(!viaKitchen);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    const r = await mutate(
      (o) =>
        withApproval(
          { permission: P.VOID_DISCOUNT, what: "trả lại món bếp đã làm", userName: me.name },
          (approval) =>
            apiFetch(`/api/orders/${o.id}/items/${line.id}/return`, {
              body: { version: o.version, quantity: qty, reason: reason.trim() || null, restock },
              approval,
            }),
        ),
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
      description={`Trả được tối đa ${qtyText(max)} ${line.unit}; số trả lại được trừ khỏi tiền`}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Đóng
          </Button>
          <Button
            size="lg"
            variant="primary"
            disabled={viaKitchen && !reason.trim()}
            loading={busy}
            onClick={() => void submit()}
          >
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
            onClick={() => setQty((q) => Math.min(max, q + 1))}
            aria-label="Thêm"
          >
            +
          </button>
        </div>
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={viaKitchen ? "Lý do khách trả, bắt buộc" : "Ghi chú, ví dụ: khách không mở"}
          aria-label={viaKitchen ? "Lý do khách trả" : "Ghi chú"}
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
          { permission: P.VOID_DISCOUNT, what: "hủy đơn đã chốt món", userName: me.name },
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
            ? `${sent} món đã chốt · cần quyền hủy món hoặc PIN quản lý · ghi nhật ký`
            : "Đơn chưa chốt món nào · bàn trở về trống · ghi nhật ký"}
        </p>
      </div>
    </Dialog>
  );
}
