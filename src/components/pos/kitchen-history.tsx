"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { formatQty, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { modifierText, STATUS_LABEL } from "./order-panel";
import { useOrderTitle, usePos } from "./pos-app";

interface TicketView {
  id: string;
  kind: "ORDER" | "CANCEL" | "REMIND" | "NOTICE";
  batch: number;
  group: string;
  fromOrder: string | null; // phiếu của đơn đã ghép vào đơn này
  tables: string;
  station: string;
  createdAt: string;
  staff: string | null;
  reason: string | null;
  items: {
    name: string;
    quantity: number;
    unit: string;
    modifiers: string[];
    note: string | null;
    priority: boolean;
  }[];
  print: { status: string; error: string | null } | null;
}

const PRINT: Record<string, { text: string; cls: string }> = {
  DONE: { text: "✓ Đã in", cls: "text-brand-700" },
  PENDING: { text: "Đang chờ in", cls: "text-subtle" },
  RUNNING: { text: "Đang in", cls: "text-subtle" },
  RETRYING: { text: "⚠ Máy in chưa phản hồi · đang thử lại", cls: "text-warn-900" },
  FAILED: { text: "⚠ In lỗi", cls: "text-danger-700" },
};
const KIND: Record<TicketView["kind"], string> = {
  ORDER: "Gửi bếp",
  CANCEL: "Phiếu hủy",
  REMIND: "Nhắc bếp",
  NOTICE: "Thông báo",
};

// Lịch sử gửi bếp của đơn (1A.5.14): phiếu theo từng lần gửi, trạng thái in, in lại (1A.6.4)
export function HistoryDrawer({ onClose }: { onClose: () => void }) {
  const { order, sendKitchen, mutate } = usePos();
  const title = useOrderTitle();
  const { data, reload } = useApi<{ tickets: TicketView[] }>(
    order ? `/api/orders/${order.id}/tickets` : null,
    ["queue.changed", "kitchen.tickets", "order.updated"],
  );
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  if (!order || typeof document === "undefined") return null;
  const tickets = data?.tickets ?? [];
  const batches = [...new Set(tickets.map((t) => t.group))];
  const drafts = order.items.filter((i) => i.status === "DRAFT");
  const sent = order.items.filter(
    (i) => !["DRAFT", "CANCELLED", "PENDING_CONFIRM"].includes(i.status),
  );

  const reprint = async (id: string) => {
    try {
      await apiFetch(`/api/kitchen-tickets/${id}/reprint`, { body: {} });
      toast.success("Đã gửi lệnh in lại");
      reload();
    } catch (e) {
      toast.error("Không in lại được", errorMessage(e));
    }
  };

  return createPortal(
    <div
      className="animate-fade fixed inset-0 z-[90] flex justify-end bg-[rgba(12,32,24,0.42)]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Lịch sử gửi bếp"
        className="flex h-full w-full max-w-[560px] flex-col bg-white shadow-pop"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line-soft px-5 py-4">
          <div>
            <h2 className="text-[20px] font-bold">Lịch sử gửi bếp · {title}</h2>
            <p className="text-[13px] text-subtle">
              {order.code} · {tickets.filter((t) => t.kind === "ORDER").length} phiếu chế biến ·{" "}
              {tickets.filter((t) => t.kind === "REMIND").length} lần nhắc ·{" "}
              {tickets.filter((t) => t.kind === "CANCEL").length} phiếu hủy
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-sunk"
          >
            <X size={17} />
          </button>
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto px-5 py-4">
          {drafts.length ? (
            <div className="mb-4 flex items-center gap-3 rounded-[14px] border border-dashed border-gold-500 bg-gold-50 px-4 py-3">
              <div className="flex-1 text-sm">
                <b>Chưa gửi:</b>{" "}
                {drafts
                  .map((d) => `${formatQty(Math.round(d.quantity * 1000))} ${d.name}`)
                  .join(", ")}
              </div>
              <Button variant="gold" onClick={() => void sendKitchen().then(() => reload())}>
                Gửi bếp ngay
              </Button>
            </div>
          ) : null}
          {tickets.length === 0 ? (
            <p className="py-6 text-center text-sm text-subtle">Đơn chưa gửi bếp lần nào</p>
          ) : null}
          <ol className="flex flex-col gap-4">
            {batches.map((b) => {
              const group = tickets.filter((t) => t.group === b);
              const first = group[0];
              return (
                <li key={b} className="relative pl-6">
                  <span
                    className={cn(
                      "absolute top-1.5 left-0 h-3 w-3 rounded-full",
                      first.kind === "ORDER"
                        ? "bg-brand-700"
                        : first.kind === "CANCEL"
                          ? "bg-danger-600"
                          : "bg-warn-500",
                    )}
                  />
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="font-bold">
                      {KIND[first.kind]}
                      {first.kind === "ORDER" ? ` lần ${first.batch}` : ""}
                      {first.fromOrder ? (
                        <span className="ml-1.5 text-[13px] font-semibold text-subtle">
                          · từ {first.tables || "mang về"} ({first.fromOrder}, đã ghép)
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[13px] text-subtle">
                      {formatTime(first.createdAt)}
                      {first.staff ? ` · ${first.staff}` : ""}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {group.map((t) => {
                      const pr = t.print ? (PRINT[t.print.status] ?? PRINT.PENDING) : null;
                      const bad = t.print && ["FAILED", "RETRYING"].includes(t.print.status);
                      return (
                        <div
                          key={t.id}
                          className={cn(
                            "rounded-[14px] border px-3.5 py-3",
                            bad
                              ? "border-warn-500/50 bg-warn-50"
                              : t.kind === "CANCEL"
                                ? "border-danger-100 bg-danger-50/40"
                                : "border-line",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex flex-wrap items-center gap-2 text-[13px]">
                              <span className="rounded-[7px] bg-danger-50 px-2 py-0.5 font-semibold text-danger-700">
                                {t.station}
                              </span>
                              {pr ? (
                                <span className={cn("font-semibold", pr.cls)}>{pr.text}</span>
                              ) : (
                                <span className="text-subtle">Khu chưa gắn máy in</span>
                              )}
                            </span>
                            {t.print ? (
                              <Button size="sm" onClick={() => void reprint(t.id)}>
                                In lại
                              </Button>
                            ) : null}
                          </div>
                          {bad && t.print?.error ? (
                            <p className="mt-1 text-xs text-warn-900">{t.print.error}</p>
                          ) : null}
                          <ul className="mt-2 flex flex-col gap-0.5 text-[15px]">
                            {t.items.map((it, i) => (
                              <li key={i}>
                                {formatQty(Math.round(it.quantity * 1000))} × {it.name}
                                {it.priority ? (
                                  <span className="font-semibold text-gold-600"> ★</span>
                                ) : null}
                                {it.modifiers.length ? (
                                  <span className="text-subtle"> · {it.modifiers.join(", ")}</span>
                                ) : null}
                                {it.note ? (
                                  <span className="font-semibold text-danger-700">
                                    {" "}
                                    · {it.note}
                                  </span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                          {t.reason ? (
                            <p
                              className={cn(
                                "mt-1 text-[13px] font-semibold",
                                t.kind === "NOTICE" ? "text-info-700" : "text-danger-700",
                              )}
                            >
                              {t.kind === "NOTICE" ? t.reason : `Lý do: ${t.reason}`}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ol>
          {sent.length ? (
            <div className="mt-6 border-t border-line-soft pt-4">
              <h3 className="mb-2 font-bold">Trạng thái món ở bếp</h3>
              {sent.map((l) => {
                const st = STATUS_LABEL[l.status] ?? STATUS_LABEL.SENT;
                return (
                  <div
                    key={l.id}
                    className="flex items-center gap-2 border-b border-line-soft py-2.5 last:border-0"
                  >
                    <span className="flex-1 text-[15px]">
                      {formatQty(Math.round(l.quantity * 1000))} × {l.name}
                      {l.modifiers.length ? (
                        <span className="text-xs text-subtle"> · {modifierText(l)}</span>
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        "rounded-[7px] px-2 py-0.5 text-xs font-semibold",
                        l.pendingWeight ? "bg-danger-50 text-danger-700" : st.cls,
                      )}
                    >
                      {l.pendingWeight ? "Chờ cân" : st.text}
                    </span>
                    {["SENT", "PREPARING"].includes(l.status) ? (
                      <Button
                        size="sm"
                        onClick={() =>
                          void mutate(
                            (o) =>
                              apiFetch(`/api/orders/${o.id}/remind`, {
                                body: { itemIds: [l.id, ...l.children.map((c) => c.id)] },
                              }),
                            {
                              ok: "Đã gửi phiếu nhắc bếp",
                            },
                          ).then(() => reload())
                        }
                      >
                        Nhắc lại
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
