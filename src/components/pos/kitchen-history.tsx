"use client";

import { useState } from "react";
import {
  BellRing,
  Check,
  CircleAlert,
  Clock3,
  ListChecks,
  Printer,
  PrinterX,
  RefreshCw,
  Send,
  Star,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button, Spinner } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { formatQty, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { listKitchenTickets } from "@/modules/orders/kitchen";
import { DirectServeButton, lineStatus, modifierText } from "./order-panel";
import { OrderDialogTitle } from "./order-dialog-title";
import { usePos } from "./pos-app";
import type { OrderLine } from "./types";

type TicketView = Awaited<ReturnType<typeof listKitchenTickets>>[number];

const PRINT: Record<string, { text: string; cls: string }> = {
  SKIPPED: { text: "Đã dừng in theo cài đặt", cls: "text-subtle" },
  DONE: { text: "Đã in", cls: "text-brand-700" },
  PENDING: { text: "Đang chờ in", cls: "text-subtle" },
  RUNNING: { text: "Đang in", cls: "text-subtle" },
  RETRYING: { text: "Máy in chưa phản hồi · đang thử lại", cls: "text-warn-900" },
  FAILED: { text: "In lỗi", cls: "text-danger-700" },
  WAITING: { text: "Chờ trạm in", cls: "text-subtle" },
  SENT: { text: "Trạm đang in", cls: "text-subtle" },
  HELD: { text: "Đang giữ lại · chọn ở mục Máy in", cls: "text-warn-900" },
};
const KIND = {
  ORDER: "Gửi bếp",
  CANCEL: "Phiếu hủy",
  REMIND: "Nhắc bếp",
  NOTICE: "Thông báo",
};
const qty = (n: number) => formatQty(Math.round(n * 1000));

function TicketRow({ ticket, reload }: { ticket: TicketView; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const { kitchenPrint } = usePos();
  const status = ticket.print?.status;
  const print = status ? (PRINT[status] ?? PRINT.PENDING) : null;
  const failed = status === "FAILED" || status === "RETRYING" || status === "HELD";
  async function reprint() {
    setBusy(true);
    try {
      await apiFetch(`/api/kitchen-tickets/${ticket.id}/reprint`, { body: {} });
      toast.success("Đã gửi lệnh in lại");
      reload();
    } catch (e) {
      toast.error("Không in lại được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="flex min-h-16 items-center justify-between gap-3 py-2 sm:min-h-[76px] sm:py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <span className="font-semibold text-muted">{ticket.station}</span>
          {print ? (
            <span className={cn("inline-flex items-center gap-1 font-medium", print.cls)}>
              {status === "DONE" ? (
                <Check size={16} aria-hidden />
              ) : failed ? (
                <CircleAlert size={16} className="shrink-0" aria-hidden />
              ) : null}
              {print.text}
            </span>
          ) : (
            <span className="text-subtle">
              {ticket.printEnabled ? "Chưa gắn máy in" : "Không in theo cài đặt"}
            </span>
          )}
        </div>
        {failed && ticket.print?.error && (
          <p className="text-[13px] text-warn-900">{ticket.print.error}</p>
        )}
        <ul className="space-y-2">
          {ticket.items.map((it, i) => (
            <li key={i} className="text-[15px]">
              <div className="flex items-start gap-2 font-semibold">
                <span className="num shrink-0 text-brand-800">{qty(it.quantity)} ×</span>
                <span>{it.name}</span>
                {it.priority && (
                  <Star
                    className="mt-1 shrink-0 fill-gold-100 text-gold-900"
                    size={16}
                    aria-label="Ưu tiên"
                  />
                )}
              </div>
              {(it.combo || it.takeaway || it.modifiers.length > 0) && (
                <p className="text-[13px] text-muted">
                  {[it.combo, it.takeaway && "Mang về", ...it.modifiers]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {it.note && <p className="text-[13px] font-medium text-danger-700">{it.note}</p>}
            </li>
          ))}
        </ul>
        {ticket.reason && (
          <p
            className={cn(
              "text-[13px] font-medium",
              ticket.kind === "NOTICE" ? "text-info-700" : "text-danger-700",
            )}
          >
            {ticket.kind === "NOTICE" ? ticket.reason : `Lý do · ${ticket.reason}`}
          </p>
        )}
      </div>
      {kitchenPrint && ticket.hasPrinter && (
        <Button
          className="min-h-10 shrink-0 self-center gap-2 px-3 text-[13px] pointer-coarse:min-h-11"
          loading={busy}
          aria-label={`In lại phiếu ${ticket.station}`}
          onClick={() => void reprint()}
        >
          {!busy && <Printer size={16} aria-hidden />} In lại
        </Button>
      )}
    </li>
  );
}

function StatusRow({ line, reload }: { line: OrderLine; reload: () => void }) {
  const { mutate } = usePos();
  const [busy, setBusy] = useState(false);
  const status = lineStatus(line);
  async function remind() {
    setBusy(true);
    try {
      await mutate(
        (o) =>
          apiFetch(`/api/orders/${o.id}/remind`, {
            body: { itemIds: [line.id, ...line.children.map((c) => c.id)] },
          }),
        { ok: "Đã nhắc bếp" },
      );
      reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="flex min-h-16 items-center justify-between gap-3 py-2 sm:min-h-[76px] sm:py-3">
      <div className="flex min-w-0 flex-col items-start gap-1">
        <div className="flex items-start gap-2 text-[15px] font-semibold">
          <span className="num shrink-0 text-muted">{qty(line.quantity)} ×</span>
          <span>{line.name}</span>
        </div>
        {line.modifiers.length > 0 && (
          <p className="text-[13px] text-muted">{modifierText(line)}</p>
        )}
        {line.note && <p className="text-[13px] text-muted">{line.note}</p>}
        <span
          className={cn(
            "inline-block rounded-md px-2 py-0.5 text-xs font-semibold",
            line.pendingWeight ? "bg-danger-50 text-danger-700" : status.cls,
          )}
        >
          {line.pendingWeight ? "Chờ cân" : status.text}
        </span>
      </div>
      {!line.manualServe && ["SENT", "PREPARING"].includes(line.status) ? (
        <Button
          aria-label={`Nhắc bếp ${line.name}`}
          loading={busy}
          className="w-[120px] shrink-0 gap-2 px-2 text-[13px] pointer-coarse:min-h-11"
          onClick={() => void remind()}
        >
          {!busy && <BellRing size={16} aria-hidden />} Nhắc bếp
        </Button>
      ) : (
        <DirectServeButton line={line} className="min-h-10 w-[120px] px-2" />
      )}
    </li>
  );
}

// Phiếu lưu nội dung tại thời điểm gửi. Tình trạng hiện tại lấy từ đơn, kể cả sau khi tách, ghép.
export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const { order, sendKitchen, kitchenScreen, kitchenPrint } = usePos();
  const title = kitchenScreen ? "Lịch sử gửi bếp" : "Lịch sử chốt món";
  const { data, error, reload } = useApi<{ tickets: TicketView[] }>(
    order ? `/api/orders/${order.id}/tickets` : null,
    ["queue.changed", "kitchen.tickets", "order.updated"],
  );
  const [sending, setSending] = useState(false);
  if (!order) return null;
  const tickets = data?.tickets ?? [];
  const batches = new Map<string, TicketView[]>();
  for (const ticket of tickets) {
    const batch = batches.get(ticket.group);
    if (batch) batch.push(ticket);
    else batches.set(ticket.group, [ticket]);
  }
  const drafts = order.items.filter((i) => i.status === "DRAFT");
  const sent = order.items.filter(
    (i) => !["DRAFT", "CANCELLED", "PENDING_CONFIRM"].includes(i.status),
  );
  const count = (kind: TicketView["kind"], title: string) => {
    const n = tickets.filter((t) => t.kind === kind).length;
    return n ? n + " " + title : null;
  };
  const summary = [
    order.code,
    count("ORDER", "phiếu chế biến"),
    count("REMIND", "lần nhắc"),
    count("CANCEL", "phiếu hủy"),
    count("NOTICE", "thông báo"),
  ]
    .filter(Boolean)
    .join(" · ");
  const showHistory = !!(tickets.length || drafts.length || !sent.length || !data || error);
  const split = showHistory && sent.length > 0;
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      title={<OrderDialogTitle>{title}</OrderDialogTitle>}
      description={summary}
      className={split ? "max-w-[928px]" : "max-w-[560px]"}
    >
      {!kitchenPrint && (
        <div
          className="mb-4 flex items-center gap-2 rounded-ctl bg-sunk px-3 py-2 text-sm font-medium text-muted"
          role="status"
        >
          <PrinterX size={16} className="shrink-0" aria-hidden />
          Đang tắt in phiếu bếp toàn quán
        </div>
      )}
      <div className={cn("grid min-w-0 gap-3", split && "md:grid-cols-2 md:gap-5")}>
        {showHistory && (
          <section aria-label="Phiếu bếp" className="min-w-0 space-y-4">
            {drafts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-ctl bg-gold-50 px-3 py-3 text-sm text-gold-900">
                <div className="min-w-0 flex-[1_1_156px]">
                  <h3 className="font-semibold">{kitchenScreen ? "Chưa gửi bếp" : "Chưa chốt"}</h3>
                  <p className="mt-1">
                    {drafts.map((d) => `${qty(d.quantity)} × ${d.name}`).join(", ")}
                  </p>
                </div>
                <Button
                  variant="gold"
                  loading={sending}
                  onClick={async () => {
                    setSending(true);
                    try {
                      if (await sendKitchen()) reload();
                    } finally {
                      setSending(false);
                    }
                  }}
                >
                  {kitchenScreen ? "Gửi bếp ngay" : "Chốt món"}
                </Button>
              </div>
            )}
            {error ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 text-sm text-danger-700"
              >
                <span>Chưa tải được lịch sử phiếu</span>
                <Button onClick={reload}>
                  <RefreshCw size={16} aria-hidden />
                  Thử lại
                </Button>
              </div>
            ) : !data ? (
              <div role="status" className="flex items-center gap-2 py-2 text-sm text-subtle">
                <Spinner /> Đang tải phiếu bếp…
              </div>
            ) : !tickets.length && !drafts.length && !sent.length ? (
              <p className="py-2 text-sm text-subtle">Đơn chưa có phiếu</p>
            ) : null}
            <ol className="space-y-4">
              {Array.from(batches, ([id, batch]) => {
                const first = batch[0];
                const Icon =
                  first.kind === "ORDER" ? Send : first.kind === "REMIND" ? BellRing : CircleAlert;
                return (
                  <li key={id}>
                    <div
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-ctl px-3 py-2",
                        first.kind === "CANCEL"
                          ? "bg-danger-50 text-danger-700"
                          : first.kind === "REMIND"
                            ? "bg-gold-50 text-gold-900"
                            : "bg-brand-50 text-brand-800",
                      )}
                    >
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <Icon size={16} aria-hidden />
                        {!first.screenEnabled && first.kind === "ORDER"
                          ? "Chốt món"
                          : KIND[first.kind]}
                        {first.kind === "ORDER" ? ` lần ${first.batch}` : ""}
                      </h3>
                      <span className="flex min-w-0 items-center gap-1 text-[13px] text-muted">
                        <Clock3 size={16} className="shrink-0" aria-hidden />
                        <time className="num" dateTime={first.createdAt}>
                          {formatTime(first.createdAt)}
                        </time>
                        {first.staff && <span>· {first.staff}</span>}
                      </span>
                    </div>
                    {first.fromOrder && (
                      <p className="mt-2 text-[13px] text-muted">
                        Ghép từ {first.tables || "đơn mang về"} · {first.fromOrder}
                      </p>
                    )}
                    <ul className="divide-y divide-line-soft px-1">
                      {batch.map((ticket) => (
                        <TicketRow key={ticket.id} ticket={ticket} reload={reload} />
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
        {sent.length > 0 && (
          <section
            aria-label="Trạng thái món"
            className={cn(
              "min-w-0",
              split && "border-t border-line pt-3 md:border-t-0 md:border-l md:pt-0 md:pl-5",
            )}
          >
            <h3 className="flex min-h-9 items-center gap-2 rounded-ctl bg-sunk px-3 py-2 text-sm font-semibold text-ink-2">
              <ListChecks size={16} aria-hidden />
              Trạng thái món
            </h3>
            <ul className="divide-y divide-line-soft px-1">
              {sent.map((line) => (
                <StatusRow key={line.id} line={line} reload={reload} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}
