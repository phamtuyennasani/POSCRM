"use client";

import { useState } from "react";
import { ChevronDown, Link2, Minus, Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Switch } from "@/components/ui/field";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/cn";
import { usePos } from "./pos-app";
import { usePosPrefs } from "./prefs";
import { FreeTablePicker, useTableGroup } from "./free-table-picker";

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
  const [picking, setPicking] = useState(false);
  const group = useTableGroup([tableId]);
  const grouped = group.extraIds.length > 0;
  const expanded = picking || group.invalid;
  if (!table) return null;
  const taken = table.orderIds.length > 0;
  const defaults = setup.defaultItems.filter((d) => d.orderTypes.includes("DINE_IN"));

  async function submit() {
    if (busy || taken || group.invalid) return;
    setBusy(true);
    const ok = await openOrder(
      {
        type: "DINE_IN",
        tableIds: group.all,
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
      title={grouped ? `Mở chung ${group.all.length} bàn` : `Mở ${table.name}`}
      description={
        grouped
          ? [`${table.name} là bàn chính`, area?.name].filter(Boolean).join(" · ")
          : [area?.name, `${table.seats} ghế`, taken ? "đã có khách" : "đang trống"]
              .filter(Boolean)
              .join(" · ")
      }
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
            disabled={taken || group.invalid}
            onClick={() => void submit()}
            data-testid="mo-ban"
          >
            {grouped ? `Mở ${group.all.length} bàn` : "Mở bàn"} · {guests} khách
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div>
          <div className="mb-2 text-sm font-semibold">
            {grouped ? "Số khách cả nhóm" : "Số khách"}
          </div>
          <div className="grid items-center gap-3 min-[720px]:grid-cols-[172px_1fr]">
            <div className="flex h-12 items-center justify-between rounded-ctl border border-line-2 focus-within:border-brand-700 focus-within:ring-2 focus-within:ring-brand-100">
              <button
                type="button"
                aria-label="Bớt khách"
                onClick={() => setGuests((g) => Math.max(1, g - 1))}
                className="flex h-full w-12 items-center justify-center rounded-ctl text-brand-700 hover:bg-brand-50"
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
                className="num h-full w-16 bg-transparent text-center text-xl font-semibold outline-none"
                aria-label="Số khách"
                data-autofocus
              />
              <button
                type="button"
                aria-label="Thêm khách"
                onClick={() => setGuests((g) => Math.min(500, g + 1))}
                className="flex h-full w-12 items-center justify-center rounded-ctl text-brand-700 hover:bg-brand-50"
              >
                <Plus size={18} />
              </button>
            </div>
            <div className="grid w-full grid-cols-4 gap-2 min-[530px]:grid-cols-8">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={guests === n}
                  onClick={() => setGuests(n)}
                  className={cn(
                    "num h-12 rounded-ctl border text-base font-semibold",
                    guests === n
                      ? "border-brand-700 bg-brand-700 text-white"
                      : "border-line-2 bg-white hover:bg-sunk",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
        {taken && !busy ? (
          <p role="alert" className="text-sm font-medium text-danger-700">
            {table.name} vừa có khách. Vui lòng chọn bàn khác.
          </p>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              className="flex min-h-11 w-full items-center gap-2 rounded-ctl border border-brand-200 bg-brand-50 px-3 py-2 text-left text-sm font-semibold text-brand-800 hover:bg-brand-100"
              aria-label="Ghép bàn trống"
              aria-expanded={expanded}
              onClick={() => setPicking(!expanded)}
            >
              <Link2 size={18} className="shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                {grouped
                  ? expanded
                    ? "Ghép bàn trống"
                    : group.all.map(group.name).join(" + ")
                  : "Ghép bàn trống"}
              </span>
              {!expanded && !grouped && (
                <span className="hidden font-normal sm:block">Một nhóm ngồi nhiều bàn</span>
              )}
              <ChevronDown
                size={17}
                className={cn("shrink-0", expanded && "rotate-180")}
                aria-hidden
              />
            </button>
            {expanded && <FreeTablePicker group={group} />}
          </div>
        )}
        {setup.staff.length ? (
          <div>
            <div className="mb-2 text-sm font-semibold">Nhân viên phục vụ</div>
            <div className="grid auto-rows-fr grid-cols-[repeat(auto-fit,minmax(116px,1fr))] gap-2">
              {[
                ...setup.staff.map((s) => ({ id: s.id as string | null, name: s.name })),
                { id: null, name: "Chưa chọn" },
              ].map((s) => (
                <button
                  key={s.id ?? "none"}
                  type="button"
                  aria-pressed={staffId === s.id}
                  onClick={() => setStaffId(s.id)}
                  className={cn(
                    "min-h-11 rounded-ctl border px-2 py-2 text-sm font-semibold",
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
