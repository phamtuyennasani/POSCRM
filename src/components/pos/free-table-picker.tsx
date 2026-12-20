"use client";

import { useState } from "react";
import { Check, Search, X } from "lucide-react";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import { matchesSearch } from "@/lib/text";
import { MAX_ORDER_TABLES } from "@/modules/orders/seating";
import { usePos } from "./pos-app";

// Giữ lựa chọn theo thứ tự chạm. Nếu máy khác nhận một bàn, cho thu ngân
// bỏ riêng bàn đó thay vì âm thầm mở đơn cho phần còn lại.
export function useTableGroup(currentIds: string[]) {
  const { floor } = usePos();
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const tables = new Map(floor.tables.map((t) => [t.id, t]));
  const available = floor.tables.filter((t) => !t.orderIds.length && !currentIds.includes(t.id));
  const unavailable = extraIds.filter(
    (id) => currentIds.includes(id) || tables.get(id)?.orderIds.length !== 0,
  );
  const all = [...currentIds, ...extraIds];
  const seats = all.reduce((total, id) => total + (tables.get(id)?.seats ?? 0), 0);
  const name = (id: string) => tables.get(id)?.name ?? "Bàn đã ngừng dùng";
  const full = all.length >= MAX_ORDER_TABLES;
  const toggle = (id: string) =>
    setExtraIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  return {
    currentIds,
    extraIds,
    available,
    unavailable,
    all,
    seats,
    name,
    full,
    toggle,
    selectOnly: (id: string | null) => setExtraIds(id ? [id] : []),
    invalid: unavailable.length > 0 || all.length > MAX_ORDER_TABLES,
    primaryArea: tables.get(currentIds[0])?.areaId,
  };
}

type TableGroup = ReturnType<typeof useTableGroup>;

export function FreeTablePicker({ group }: { group: TableGroup }) {
  const { floor } = usePos();
  const [area, setArea] = useState("all");
  const [query, setQuery] = useState("");
  const { available, currentIds, extraIds, unavailable, full, toggle, name } = group;
  const areas = new Map(floor.areas.map((a) => [a.id, a.name]));
  const visible = available
    .filter((t) => (area === "all" || t.areaId === area) && matchesSearch(t.name, query))
    .sort(
      (a, b) => Number(b.areaId === group.primaryArea) - Number(a.areaId === group.primaryArea),
    );

  return (
    <section aria-label="Chọn bàn trống để ghép" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl bg-sunk px-3 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {currentIds.map((id) => (
            <span
              key={id}
              className="rounded-lg bg-brand-700 px-2.5 py-1.5 text-sm font-semibold text-white"
            >
              {name(id)}
            </span>
          ))}
          {extraIds.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => toggle(id)}
              aria-label={`Bỏ chọn ${name(id)}`}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-lg border bg-white pr-2 pl-2.5 text-sm font-semibold",
                unavailable.includes(id)
                  ? "border-danger-100 text-danger-700"
                  : "border-brand-200 text-brand-800 hover:bg-brand-50",
              )}
            >
              {name(id)} <X size={15} aria-hidden />
            </button>
          ))}
        </div>
        <span aria-live="polite" className="num text-sm font-semibold text-muted">
          {group.all.length} bàn · {group.seats} ghế · 1 hóa đơn
        </span>
      </div>
      {unavailable.length > 0 ? (
        <p role="alert" className="text-sm font-medium text-danger-700">
          {unavailable.map(name).join(", ")} không còn trống. Bỏ chọn bàn này để tiếp tục.
        </p>
      ) : full ? (
        <p className="text-sm text-subtle">Mỗi đơn ghép tối đa {MAX_ORDER_TABLES} bàn.</p>
      ) : null}
      {available.length ? (
        <>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute top-3 left-3 text-subtle"
                aria-hidden
              />
              <Input
                type="search"
                className="pl-9"
                placeholder="Tìm bàn"
                aria-label="Tìm bàn trống"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {floor.areas.length > 1 && (
              <Select
                aria-label="Lọc theo khu vực"
                className="w-[45%] max-w-52"
                value={area}
                onChange={(e) => setArea(e.target.value)}
              >
                <option value="all">Tất cả khu vực</option>
                {floor.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <div className="thin-scroll grid max-h-[230px] sm:max-h-[308px] grid-cols-[repeat(auto-fill,minmax(min(100%,132px),1fr))] gap-2 overflow-y-auto p-0.5">
            {visible.map((t) => {
              const selected = extraIds.includes(t.id);
              const booking = floor.bookings.find((b) => b.tableId === t.id);
              return (
                <button
                  type="button"
                  key={t.id}
                  data-testid={`ghep-${t.name}`}
                  aria-pressed={selected}
                  disabled={full && !selected}
                  onClick={() => toggle(t.id)}
                  className={cn(
                    "flex min-h-[70px] min-w-0 flex-col justify-center gap-1 rounded-ctl border px-3 py-2 text-left transition-colors disabled:opacity-50",
                    selected
                      ? "border-brand-700 bg-brand-50 text-brand-800 ring-1 ring-brand-700"
                      : "border-line-2 bg-white hover:border-brand-700",
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-1 font-semibold">
                    <span className="min-w-0 wrap-anywhere">{t.name}</span>
                    {selected && (
                      <Check size={16} strokeWidth={2.5} className="shrink-0" aria-hidden />
                    )}
                  </span>
                  <span className="text-xs text-muted">
                    {t.seats} ghế{floor.areas.length > 1 ? ` · ${areas.get(t.areaId)}` : ""}
                  </span>
                  {booking && (
                    <span className="text-xs font-semibold text-gold-900">
                      Đặt {formatTime(booking.startAt)} · {booking.guests} khách
                    </span>
                  )}
                  {!!t.qrPending && (
                    <span className="text-xs font-semibold text-gold-900">
                      QR · {t.qrPending} món chờ
                    </span>
                  )}
                </button>
              );
            })}
            {!visible.length && (
              <p className="col-span-full py-3 text-center text-sm text-subtle">
                Không tìm thấy bàn trống phù hợp.
              </p>
            )}
          </div>
        </>
      ) : (
        <p className="py-2 text-sm text-subtle">Hiện không còn bàn trống để ghép.</p>
      )}
    </section>
  );
}
