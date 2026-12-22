"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { formatTime } from "@/lib/format";
import type { PrintQueue } from "@/modules/printing/delivery";
import { usePos } from "./pos-app";

/** Phiếu trạm in chưa in được, chỉ hỏi khi chi nhánh có máy in nối qua trạm (8B.8). */
export function usePrintQueue() {
  const { setup } = usePos();
  return useApi<PrintQueue>(
    setup.printers.some((p) => p.viaAgent) ? "/api/pos/print-queue" : null,
    ["queue.changed", "printer.status"],
  );
}

// Phiếu chờ trạm quá lâu hoặc không rõ đã ra giấy chưa: thu ngân chọn in hay bỏ (8B.5).
export function HeldTickets() {
  const { data, reload } = usePrintQueue();
  const [busy, setBusy] = useState<string | null>(null);
  if (!data || (!data.held.length && !data.stuck)) return null;

  async function decide(id: string, print: boolean) {
    setBusy(id);
    try {
      await apiFetch(`/api/pos/print-queue/${id}`, { body: { print } });
      toast.success(print ? "Đã cho in" : "Đã bỏ phiếu");
    } catch (e) {
      toast.error("Chưa thực hiện được", errorMessage(e));
    } finally {
      setBusy(null);
      reload();
    }
  }
  return (
    <section className="mb-2 rounded-[12px] border border-warn-500/50 bg-warn-50 px-4 py-3">
      {data.held.length ? (
        <>
          <h3 className="font-semibold text-warn-900">Phiếu chưa in, chọn in hay bỏ</h3>
          <ul className="mt-1 divide-y divide-warn-500/30">
            {data.held.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <div className="min-w-0 flex-1 basis-52">
                  <div className="text-sm font-semibold">{t.label}</div>
                  <div className="text-xs text-warn-900">
                    {[`Lúc ${formatTime(t.createdAt)}`, t.printer, t.reason]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button disabled={!!busy} onClick={() => void decide(t.id, false)}>
                    Bỏ
                  </Button>
                  <Button
                    variant="primary"
                    loading={busy === t.id}
                    disabled={!!busy}
                    onClick={() => void decide(t.id, true)}
                  >
                    {t.maybePrinted ? "In lại" : "In"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {data.stuck ? (
        <p className="text-sm text-warn-900">{data.stuck} phiếu đang chờ máy in.</p>
      ) : null}
    </section>
  );
}
