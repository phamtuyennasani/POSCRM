"use client";

import { useMemo, useState } from "react";
import {
  CalendarDays,
  Clock,
  Grid2X2,
  Search,
  ShoppingBag,
  Smartphone,
  Users,
  Utensils,
  WalletCards,
} from "lucide-react";
import { useNow } from "@/lib/client/clock";
import { formatDuration, formatMoney } from "@/lib/format";
import { matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { Pills } from "@/components/ui/tabs";
import { usePos } from "./pos-app";
import { shortcutLabel } from "./shortcuts";
import { orderLabel, type FloorOrder } from "./types";
import dynamic from "next/dynamic";
import { businessDay } from "@/lib/business-day";
import { Wallet, counterLabel } from "./crm-dialogs";
import { P } from "@/modules/auth/permissions";
import { NoShiftBanner } from "./shift-dialogs";

/** Sơ đồ nhỏ cho biết sức chứa. Số ghi bên cạnh vẫn là số ghế thực của bàn lớn. */
function TablePlan({ seats }: { seats: number }) {
  const top = Math.min(5, Math.ceil(seats / 2));
  const bottom = Math.min(5, Math.floor(seats / 2));
  const row = (count: number, y: number) =>
    Array.from({ length: count }, (_, i) => (
      <rect
        key={i}
        x={32 - count * 6 + i * 12 + 1}
        y={y}
        width="10"
        height="4"
        rx="2"
        fill="currentColor"
      />
    ));
  const width = Math.min(60, Math.max(28, 12 * top + 4));
  return (
    <svg aria-hidden="true" viewBox="0 0 64 40" width="56" height="36" className="text-line-strong">
      {row(top, 1)}
      <rect
        x={32 - width / 2}
        y="8"
        width={width}
        height="24"
        rx="6"
        fill="var(--color-soft)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {row(bottom, 35)}
    </svg>
  );
}

export function ModeToggle() {
  const { mode, setMode, shortcuts } = usePos();
  const items = [
    ["floor", "showFloor", Grid2X2],
    ["menu", "showMenu", Utensils],
  ] as const;
  return (
    <div
      className="inline-flex max-w-full shrink-0 rounded-xl bg-sunk-2 p-1"
      role="tablist"
      aria-label="Màn hình bán hàng"
    >
      {items.map(([value, action, Icon]) => {
        const active = mode === value;
        const key = shortcuts[action];
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={active}
            aria-keyshortcuts={key || undefined}
            onClick={() => setMode(value)}
            className={cn(
              "flex min-h-10 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-lg px-2 py-1 text-sm font-semibold xl:px-3",
              active ? "bg-white text-ink shadow-sm" : "text-subtle hover:text-ink",
            )}
          >
            <Icon size={16} aria-hidden />
            <span className="whitespace-nowrap">{shortcutLabel(action)}</span>
            {key && (
              <kbd
                aria-hidden="true"
                className={cn(
                  "rounded-[5px] border px-1.5 text-[11px] leading-5 font-medium whitespace-nowrap",
                  active
                    ? "border-brand-200 bg-brand-50 text-brand-800"
                    : "border-line-2 bg-white/70 text-muted",
                )}
              >
                {key}
              </kbd>
            )}
          </button>
        );
      })}
    </div>
  );
}

const BookingDialog = dynamic(() => import("./booking-dialog"));

type StatusFilter = "all" | "free" | "busy" | "provisional";

// Sơ đồ bàn dạng lưới theo khu vực (1A.5.3 đến 1A.5.6); bàn phụ của đơn nhiều bàn hiện "đã gộp"
export function FloorView() {
  const {
    floor,
    can,
    setup,
    catalog,
    order,
    tapTable,
    startTakeaway,
    startAppOrder,
    selectOrder,
    tableSearchRef,
    shortcuts,
  } = usePos();
  const [area, setArea] = useState<string>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [q, setQ] = useState("");
  const now = useNow();
  const [wallet, showWallet] = useState(false);
  const counter = can(P.PAYMENT) && counterLabel(setup.wallet);
  const [bookingDay, showBookings] = useState("");
  const bookings = floor.bookings ?? [];
  const due = now ? bookings.filter((b) => Date.parse(b.startAt) <= +now + 1800000) : [];
  const late = now ? due.filter((b) => Date.parse(b.startAt) < +now).length : 0;

  const orders = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);
  const tableNames = useMemo(
    () => new Map(floor.tables.map((t) => [t.id, t.name])),
    [floor.tables],
  );
  const stateOf = (orderIds: string[]): StatusFilter => {
    if (orderIds.length === 0) return "free";
    return orderIds.some((id) => orders.get(id)?.provisional) ? "provisional" : "busy";
  };
  const inArea = floor.tables.filter((t) => area === "all" || t.areaId === area);
  const visible = inArea.filter(
    (t) =>
      (status === "all" ||
        stateOf(t.orderIds) === status ||
        (status === "busy" && stateOf(t.orderIds) === "provisional")) &&
      matchesSearch(t.name, q),
  );
  const used = floor.tables.filter((t) => t.orderIds.length > 0).length;
  const guests = floor.orders
    .filter((o) => o.type === "DINE_IN")
    .reduce((s, o) => s + o.guestCount, 0);
  const away = floor.orders.filter(
    (o) => o.type !== "DINE_IN" && matchesSearch(orderLabel(o, floor), q),
  );
  const takeaways = away.filter((o) => !o.appOrderCode);
  const appOrders = away.filter((o) => o.appOrderCode);
  const count = (f: StatusFilter) =>
    inArea.filter(
      (t) =>
        f === "all" ||
        stateOf(t.orderIds) === f ||
        (f === "busy" && stateOf(t.orderIds) === "provisional"),
    ).length;

  const minutes = (o?: FloorOrder) =>
    o && now ? (now.getTime() - new Date(o.openedAt).getTime()) / 60_000 : 0;

  return (
    <div className="flex flex-col gap-3">
      <NoShiftBanner />
      {counter && wallet && <Wallet close={() => showWallet(false)} />}
      {can(P.PAYMENT) && bookingDay && (
        <BookingDialog initialDay={bookingDay} close={() => showBookings("")} />
      )}
      {can(P.PAYMENT) && due.length > 0 && (
        <button
          type="button"
          className="rounded-xl border border-gold-100 bg-gold-50 p-3 text-left text-sm font-semibold text-gold-900 hover:bg-gold-100"
          onClick={() => showBookings(businessDay(new Date(due[0].startAt), "00:00"))}
        >
          Lịch hẹn · {due.length - late} lượt sắp đến · {late} phiếu quá giờ · Xem lịch
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={startTakeaway}
          aria-keyshortcuts={shortcuts.takeaway || undefined}
          className="flex h-11 items-center gap-2 rounded-ctl border border-brand-200 bg-white px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50"
        >
          <ShoppingBag size={17} /> Bán mang về
          {shortcuts.takeaway && (
            <kbd className="hidden rounded bg-brand-50 px-1.5 text-xs xl:inline">
              {shortcuts.takeaway}
            </kbd>
          )}
        </button>
        {can(P.PAYMENT) && (
          <>
            <button
              type="button"
              className="inline-flex h-11 items-center gap-2 rounded-ctl border border-line bg-white px-3 text-sm font-medium hover:bg-soft"
              onClick={() => showBookings(businessDay(new Date(), "00:00"))}
            >
              <CalendarDays size={16} /> Lịch hẹn
            </button>
            {counter && (
              <button
                className="inline-flex h-11 items-center gap-2 rounded-ctl border border-line bg-white px-3 text-sm font-medium hover:bg-soft"
                type="button"
                onClick={() => showWallet(true)}
              >
                <WalletCards size={16} /> {counter}
              </button>
            )}
          </>
        )}
        {/* Quán chưa khai báo app nào thì không hiện (2.7.1) */}
        {catalog.apps.length ? (
          <button
            type="button"
            onClick={startAppOrder}
            aria-keyshortcuts={shortcuts.app || undefined}
            className="flex h-11 items-center gap-2 rounded-ctl border border-line bg-white px-3 text-sm font-medium hover:bg-sunk"
            data-testid="nut-don-app"
          >
            <Smartphone size={17} /> Đơn từ app
            {shortcuts.app && (
              <kbd className="hidden rounded-[5px] bg-sunk-2 px-1.5 text-xs xl:inline">
                {shortcuts.app}
              </kbd>
            )}
          </button>
        ) : null}
        <label className="ml-auto flex h-11 min-w-36 flex-1 items-center gap-2 rounded-ctl border border-line-2 bg-white px-3 focus-within:border-brand-700">
          <Search size={16} className="text-subtle" />
          <input
            ref={tableSearchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && visible.length === 1) tapTable(visible[0].id);
              if (e.key === "Escape") setQ("");
            }}
            aria-label="Tìm bàn"
            aria-keyshortcuts={shortcuts.tables || undefined}
            placeholder="Tìm bàn"
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
          />
          {!q && shortcuts.tables && (
            <kbd className="rounded-[5px] bg-sunk px-1.5 text-xs text-subtle">
              {shortcuts.tables}
            </kbd>
          )}
        </label>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
        <ModeToggle />
        <div className="ml-auto flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] text-subtle">
          <span>
            <b className="num text-lg text-ink">{used}</b> / {floor.tables.length} bàn đang dùng
          </span>
          <span>
            <b className="num text-lg text-ink">{guests}</b> khách
          </span>
          <span>
            <b className="num text-lg text-ink">{takeaways.length}</b> đơn mang về
          </span>
          {catalog.apps.length || appOrders.length ? (
            <span>
              <b className="num text-lg text-ink">{appOrders.length}</b> đơn app
            </span>
          ) : null}
        </div>
      </div>

      <Pills
        size="lg"
        value={area}
        onChange={setArea}
        items={[
          { value: "all", label: "Tất cả", count: floor.tables.length },
          ...floor.areas.map((a) => ({
            value: a.id,
            label: a.name,
            count: floor.tables.filter((t) => t.areaId === a.id).length,
          })),
        ]}
      />
      <div className="flex flex-wrap gap-1 border-b border-line pb-2">
        {(
          [
            ["all", "Tất cả", "bg-ink"],
            ["free", "Trống", "bg-ghost"],
            ["busy", "Có khách", "bg-brand-600"],
            ["provisional", "Đã in tạm tính", "bg-gold-500"],
          ] as [StatusFilter, string, string][]
        ).map(([v, label, dot]) => (
          <button
            key={v}
            type="button"
            aria-pressed={status === v}
            onClick={() => setStatus(v)}
            className={cn(
              "flex h-9 items-center gap-2 rounded-lg px-3 text-[13px] font-medium",
              status === v ? "bg-white text-ink shadow-xs" : "text-ink-2 hover:bg-sunk",
            )}
          >
            <span className={cn("h-2 w-2 rounded-full", dot)} />
            {label} <span className="num text-subtle">{count(v)}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,164px),1fr))] gap-3">
        {visible.map((t) => {
          const os = t.orderIds.map((id) => orders.get(id)).filter((o): o is FloorOrder => !!o);
          const o = os[0];
          const requested = os.some((row) => row.paymentRequest);
          const st = stateOf(t.orderIds);
          const selected = !!order && t.orderIds.includes(order.id);
          const total = os.reduce((s, x) => s + x.total, 0);
          // Bàn phụ của đơn ngồi nhiều bàn (1A.5.4): hiện "đã gộp", tiền nằm ở bàn chính
          const mainId = os.length === 1 && o.tableIds[0] !== t.id ? o.tableIds[0] : null;
          const mainName = mainId ? tableNames.get(mainId) : null;
          const joined =
            os.length === 1 && !mainId
              ? o.tableIds
                  .slice(1)
                  .map((id) => tableNames.get(id))
                  .filter(Boolean)
              : [];
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => tapTable(t.id)}
              data-testid={`ban-${t.name}`}
              className={cn(
                "group flex min-h-28 min-w-0 flex-col gap-2 rounded-card border p-3 text-left shadow-xs transition-colors",
                st === "free" && "border-line bg-white hover:border-brand-200",
                !requested &&
                  st === "busy" &&
                  "border-brand-200 bg-brand-50 hover:border-brand-700",
                requested && "border-red-400 bg-red-50 hover:border-red-600",
                !requested &&
                  st === "provisional" &&
                  "border-gold-100 bg-gold-50 hover:border-gold-500",
                mainName && "border-dashed",
                selected &&
                  (requested ? "ring-2 ring-red-600" : "border-brand-700 ring-1 ring-brand-700"),
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="min-w-0">
                  <span
                    className={cn(
                      "table-ticket text-base",
                      requested
                        ? "bg-red-700 text-white"
                        : st === "free"
                          ? "bg-sunk text-ink group-hover:bg-brand-100"
                          : st === "busy"
                            ? "bg-brand-700 text-white"
                            : "bg-gold-100 text-gold-900",
                    )}
                  >
                    {t.name}
                  </span>
                  {!!t.qrPending && (
                    <span className="ml-1 rounded-md bg-amber-100 px-1.5 py-1 text-xs text-amber-900">
                      QR {t.qrPending}
                    </span>
                  )}
                </span>
                {requested ? (
                  <span className="rounded-md bg-red-100 px-2 py-1 text-xs font-bold text-red-800">
                    Gọi thanh toán
                  </span>
                ) : st === "free" ? (
                  <span className="text-xs font-medium text-subtle">Trống</span>
                ) : mainName ? (
                  <span className="rounded-[7px] bg-info-50 px-2 py-0.5 text-xs font-semibold text-info-700">
                    Đã gộp
                  </span>
                ) : st === "provisional" ? (
                  <span className="rounded-[7px] bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-900">
                    Đã in tạm tính
                  </span>
                ) : (
                  <span className="text-xs font-medium text-brand-700">
                    {os.length > 1 ? `${os.length} hóa đơn` : "Có khách"}
                  </span>
                )}
              </div>
              {bookings
                .filter((b) => b.tableId === t.id)
                .map((b) => (
                  <span key={b.startAt} className="mt-1 text-xs font-bold text-gold-900">
                    Đặt{" "}
                    {new Date(b.startAt).toLocaleTimeString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    · {b.guests} khách
                  </span>
                ))}
              {mainName ? (
                <span className="mt-auto text-[13px] font-semibold text-info-700">
                  Đã gộp vào {mainName} · cùng đơn {o.code}
                </span>
              ) : o ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
                    <span className="flex items-center gap-1">
                      <Users size={13} /> {os.reduce((s, x) => s + x.guestCount, 0)} khách
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock size={13} /> {formatDuration(minutes(o))}
                    </span>
                  </div>
                  {joined.length > 0 && (
                    <span className="text-[13px] font-semibold text-brand-800">
                      Ghép cùng {joined[0]}
                      {joined.length > 1 ? ` và ${joined.length - 1} bàn khác` : ""}
                    </span>
                  )}
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
                    <span className="num text-lg leading-tight font-semibold">
                      {formatMoney(total)}đ
                    </span>
                    {os.some((x) => x.drafts > 0) ? (
                      <span className="rounded-[6px] bg-warn-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-warn-900">
                        chưa gửi
                      </span>
                    ) : os.some((x) => x.pendingWeight) ? (
                      <span className="rounded-[6px] bg-danger-50 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-danger-700">
                        chờ cân
                      </span>
                    ) : null}
                  </div>
                </>
              ) : (
                <span className="mt-auto flex items-center justify-between text-[13px] text-subtle">
                  <span>
                    {t.seats} ghế<span className="sr-only"> · Chạm để mở bàn</span>
                  </span>
                  <TablePlan seats={t.seats} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-subtle">
          {floor.tables.length === 0
            ? "Chưa có bàn. Thêm khu vực, bàn ở trang Quản lý → Khu vực, bàn."
            : "Không có bàn khớp bộ lọc"}
        </p>
      ) : null}

      {status === "all" || status === "busy"
        ? (
            [
              ["Mang về", takeaways],
              ["Đơn từ app", appOrders],
            ] as const
          ).map(([heading, list]) =>
            list.length ? (
              <section key={heading} className="flex flex-col gap-3">
                <div className="mt-2 text-sm font-semibold text-subtle">
                  {heading} · {list.length}
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,164px),1fr))] gap-3">
                  {list.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => selectOrder(o.id)}
                      className={cn(
                        "flex min-h-[96px] flex-col rounded-[16px] border border-info-50 bg-white p-3.5 text-left hover:border-info-700",
                        order?.id === o.id && "border-brand-700 ring-1 ring-brand-700",
                      )}
                    >
                      {o.appOrderCode ? (
                        <span className="text-[13px] font-semibold text-info-700">
                          {o.channelName}
                        </span>
                      ) : null}
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0 text-lg leading-snug font-bold break-words">
                          {o.appOrderCode ?? orderLabel(o, floor)}
                        </span>
                        <span className="shrink-0 pt-0.5 text-[13px] text-subtle">
                          {formatDuration(minutes(o))}
                        </span>
                      </span>
                      <span className="text-xs text-subtle">{o.code}</span>
                      <span className="mt-auto flex items-end justify-between gap-2 pt-2">
                        <span className="num text-lg font-bold">{formatMoney(o.total)}</span>
                        {o.drafts > 0 ? (
                          <span className="rounded-[6px] bg-warn-100 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-warn-900">
                            chưa gửi
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null,
          )
        : null}
    </div>
  );
}
