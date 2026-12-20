"use client";
import { useState, useRef, useEffect } from "react";
import { ShoppingBag } from "lucide-react";
import type { incoming } from "@/modules/extensions/shop";
import { usePos } from "@/components/pos/pos-app";
import { useApi } from "@/lib/client/use-api";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { Dialog } from "@/components/ui/dialog";
import { formatVnd } from "@/lib/format";
function ring() {
  try {
    const sound = new AudioContext();
    const tone = sound.createOscillator(),
      gain = sound.createGain();
    tone.frequency.value = 740;
    gain.gain.value = 0.08;
    gain.gain.exponentialRampToValueAtTime(0.001, sound.currentTime + 0.5);
    tone.connect(gain).connect(sound.destination);
    tone.onended = () => void sound.close();
    tone.start();
    tone.stop(sound.currentTime + 0.5);
  } catch {}
}
const url = "/api/pos/online";
export function OnlineInbox() {
  const { data, reload, error } = useApi<Awaited<ReturnType<typeof incoming>>>(url, [
    "tables.changed",
    "order.updated",
  ]);
  const { selectOrder, kitchenScreen } = usePos();
  const [open, set] = useState(false),
    [busy, wait] = useState(false);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const id = setInterval(reload, 4000);
    return () => clearInterval(id);
  }, [reload]);
  useEffect(() => {
    if (!data) return;
    const next = new Set(
      data.filter((r) => ["VERIFY", "PENDING"].includes(r.status)).map((r) => r.id + r.status),
    );
    if ([...next].some((k) => !seen.current.has(k))) {
      ring();
      toast.info("Đơn online", "Có yêu cầu mới cần xử lý");
    }
    seen.current = next;
  }, [data]);
  async function act(id: string, op: string, reason?: string) {
    wait(true);
    try {
      await apiFetch(url, { body: { id, op, reason }, idempotencyKey: newKey("online") });
      reload();
    } catch (e) {
      toast.error("Chưa xử lý", errorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-label="Đơn online"
        title="Đơn online"
        className="relative grid size-10 shrink-0 place-items-center rounded-ctl text-ink-2 hover:bg-sunk"
        onClick={() => {
          set(true);
          reload();
        }}
      >
        <ShoppingBag size={20} />
        {!!data?.length && (
          <span className="absolute -right-1 -top-1 rounded-full bg-amber-300 px-1.5 text-xs font-bold text-brand-950">
            {data.length}
          </span>
        )}
      </button>
      {open && (
        <Dialog title="Đơn online" open size="lg" onClose={() => set(false)}>
          {error || (!data?.length && "Chưa có đơn chờ xử lý.")}
          {data?.map((r) => (
            <section key={r.id} className="mb-3 space-y-3 rounded-xl border border-line p-4">
              <p>
                <b>
                  {r.name} · {r.phone}
                </b>{" "}
                · {new Date(r.pickup).toLocaleString("vi-VN")}
                <br />
                {r.delivery ? "Giao tới " + r.address : "Đến lấy"} ·{" "}
                {r.prepaid ? "Chuyển khoản" : "Thanh toán khi nhận"}
              </p>
              <div>
                {r.lines.map((l, i) => (
                  <p key={i} className="flex justify-between gap-2">
                    <span>
                      {l.quantity} × {l.name}
                    </span>
                    <b>{formatVnd(l.quantity * l.price)}</b>
                  </p>
                ))}
              </div>
              {r.status === "VERIFY" ? (
                <p className="rounded-xl bg-warn-50 p-3">
                  Gọi số khách cung cấp, đọc mã <strong className="tracking-widest">{r.pin}</strong>{" "}
                  cho khách nhập. Mã có hiệu lực 5 phút.
                </p>
              ) : r.status === "PENDING" ? (
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act(r.id, "REJECTED", String(new FormData(e.currentTarget).get("reason")));
                  }}
                >
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() => void act(r.id, "ACCEPTED")}
                  >
                    {kitchenScreen ? "Xác nhận và gửi bếp" : "Xác nhận và chốt món"}
                  </Button>
                  <Input
                    className="min-w-40 flex-1"
                    name="reason"
                    required
                    maxLength={200}
                    placeholder="Lý do từ chối"
                  />
                  <Button disabled={busy} type="submit">
                    Từ chối
                  </Button>
                </form>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => {
                      selectOrder(r.orderId, { toMenu: true });
                      set(false);
                    }}
                  >
                    Mở đơn bán
                  </Button>
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        r.id,
                        r.status === "ACCEPTED"
                          ? "READY"
                          : r.status === "READY" && r.delivery
                            ? "ON_ROUTE"
                            : "DONE",
                      )
                    }
                  >
                    {r.status === "ACCEPTED"
                      ? "Đã làm xong"
                      : r.status === "READY" && r.delivery
                        ? "Bắt đầu giao"
                        : "Đã giao xong"}
                  </Button>
                </div>
              )}
            </section>
          ))}
        </Dialog>
      )}
    </>
  );
}
