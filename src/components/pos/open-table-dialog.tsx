"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Switch } from "@/components/ui/field";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/cn";
import { usePos } from "./pos-app";
import { usePosPrefs } from "./prefs";

// Mở bàn (1A.5.6): số khách, nhân viên phụ trách, ghi chú, món tự thêm, chuyển sang thực đơn.
export function OpenTableDialog({ tableId, onClose }: { tableId: string; onClose: () => void }) {
  const { floor, setup, me, openOrder, startTakeaway } = usePos();
  const [prefs, setPrefs] = usePosPrefs();
  const table = floor.tables.find((t) => t.id === tableId);
  const area = floor.areas.find((a) => a.id === table?.areaId);
  const isStaff = setup.staff.some((s) => s.id === me.id) && /phục vụ/i.test(me.roleName);
  const [guests, setGuests] = useState(Math.min(table?.seats ?? 2, 2));
  const [staffId, setStaffId] = useState<string | null>(isStaff ? me.id : null);
  const [note, setNote] = useState("");
  const [skip, setSkip] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  if (!table) return null;
  const defaults = setup.defaultItems.filter((d) => d.orderTypes.includes("DINE_IN"));

  async function submit() {
    setBusy(true);
    const ok = await openOrder(
      {
        type: "DINE_IN",
        tableIds: [tableId],
        guestCount: guests,
        note: note.trim() || null,
        staffId,
        skipDefaultItemIds: skip,
      },
      prefs.jumpToMenu,
    );
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`Mở ${table.name}`}
      description={[area?.name, `${table.seats} ghế`, "đang trống"].filter(Boolean).join(" · ")}
      footer={
        <>
          <button
            type="button"
            className="mr-auto text-sm font-semibold text-brand-700"
            onClick={() => {
              onClose();
              startTakeaway();
            }}
          >
            Bán mang về thay vì tại bàn
          </button>
          <Button size="lg" onClick={onClose}>
            Hủy
          </Button>
          <Button
            size="lg"
            variant="primary"
            loading={busy}
            onClick={() => void submit()}
            data-testid="mo-ban"
          >
            Mở bàn · {guests} khách
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div>
          <div className="mb-2 text-sm font-semibold">Số khách</div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-14 items-center rounded-[14px] border-2 border-brand-700 bg-brand-50">
              <button
                type="button"
                aria-label="Bớt khách"
                onClick={() => setGuests((g) => Math.max(1, g - 1))}
                className="flex h-full w-14 items-center justify-center"
              >
                <Minus size={18} />
              </button>
              <input
                inputMode="numeric"
                value={guests}
                onChange={(e) =>
                  setGuests(
                    Math.max(1, Math.min(500, Number(e.target.value.replace(/\D/g, "")) || 1)),
                  )
                }
                className="num h-full w-14 bg-transparent text-center text-[28px] font-bold outline-none"
                aria-label="Số khách"
                data-autofocus
              />
              <button
                type="button"
                aria-label="Thêm khách"
                onClick={() => setGuests((g) => Math.min(500, g + 1))}
                className="flex h-full w-14 items-center justify-center"
              >
                <Plus size={18} />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setGuests(n)}
                  className={cn(
                    "num h-12 w-12 rounded-[12px] border text-[17px] font-semibold",
                    guests === n
                      ? "border-brand-950 bg-brand-950 text-white"
                      : "border-line-2 bg-white hover:bg-sunk",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
        {setup.staff.length ? (
          <div>
            <div className="mb-2 text-sm font-semibold">Nhân viên phục vụ</div>
            <div className="flex flex-wrap gap-2">
              {[
                ...setup.staff.map((s) => ({ id: s.id as string | null, name: s.name })),
                { id: null, name: "Chưa chọn" },
              ].map((s) => (
                <button
                  key={s.id ?? "none"}
                  type="button"
                  onClick={() => setStaffId(s.id)}
                  className={cn(
                    "h-11 rounded-full border px-4 text-[15px] font-semibold",
                    staffId === s.id
                      ? "border-brand-700 bg-brand-50 text-brand-700"
                      : "border-line-2 bg-white hover:bg-sunk",
                  )}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div>
          <div className="mb-2 text-sm font-semibold">Ghi chú cả đơn</div>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ví dụ: sinh nhật, cần ghế trẻ em"
            maxLength={500}
          />
        </div>
        {defaults.length ? (
          <div className="rounded-[14px] bg-sunk px-4 py-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold">Món tự thêm khi mở bàn</span>
              <span className="text-xs text-subtle">theo cài đặt của quán</span>
            </div>
            <div className="flex flex-col gap-2">
              {defaults.map((d) => {
                const qty = d.perGuest ? d.quantity * guests : d.quantity;
                const on = !skip.includes(d.id);
                return (
                  <div key={d.id} className="flex items-center gap-3">
                    <Switch
                      checked={on}
                      onChange={(v) =>
                        setSkip((s) => (v ? s.filter((x) => x !== d.id) : [...s, d.id]))
                      }
                      text={`${qty} × ${d.name}`}
                    />
                    <span className="num ml-auto text-sm text-subtle">
                      {d.price ? formatMoney(d.price * qty) : "Miễn phí"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
        <label className="flex items-center gap-2.5 text-[15px]">
          <input
            type="checkbox"
            checked={prefs.jumpToMenu}
            onChange={(e) => setPrefs({ jumpToMenu: e.target.checked })}
            className="h-5 w-5 accent-[var(--color-brand-700)]"
          />
          Mở xong chuyển sang thực đơn để gọi món
        </label>
      </div>
    </Dialog>
  );
}

// Một bàn đang có nhiều hóa đơn: chọn hóa đơn để xem
export function ChooseOrderDialog({ tableId, onClose }: { tableId: string; onClose: () => void }) {
  const { floor, selectOrder } = usePos();
  const table = floor.tables.find((t) => t.id === tableId);
  const orders = floor.orders.filter((o) => table?.orderIds.includes(o.id));
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`${table?.name ?? "Bàn"} có ${orders.length} hóa đơn`}
    >
      <div className="flex flex-col gap-2">
        {orders.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => {
              onClose();
              selectOrder(o.id);
            }}
            className="flex items-center justify-between rounded-[12px] border border-line px-4 py-3 text-left hover:bg-sunk"
          >
            <span>
              <span className="block font-semibold">{o.code}</span>
              <span className="text-xs text-subtle">{o.guestCount} khách</span>
            </span>
            <span className="num font-semibold">{formatMoney(o.total)}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
