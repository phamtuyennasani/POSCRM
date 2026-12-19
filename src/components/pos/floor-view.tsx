"use client";

import { useMemo, useState } from "react";
import { Clock, Search, ShoppingBag, Smartphone, Users } from "lucide-react";
import { useNow } from "@/lib/client/clock";
import { formatDuration, formatMoney } from "@/lib/format";
import { matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { Pills } from "@/components/ui/tabs";
import { usePos, type Mode } from "./pos-app";
import { orderLabel, type FloorOrder } from "./types";
import Link from "next/link";
import { Wallet } from "./crm-dialogs";
import { P } from "@/modules/auth/permissions";
import { NoShiftBanner } from "./shift-dialogs";

export function ModeToggle() {
  const { mode, setMode } = usePos();
  const items: [Mode, string][] = [
    ["floor", "Phòng bàn"],
    ["menu", "Thực đơn"],
  ];
  return (
    <div className="flex shrink-0 rounded-[13px] bg-sunk-2 p-1" role="tablist">
      {items.map(([m, label]) => (
        <button
          key={m}
          type="button"
          role="tab"
          aria-selected={mode === m}
          onClick={() => setMode(m)}
          className={cn(
            "h-10 rounded-[10px] px-5 text-[15px] font-semibold",
            mode === m ? "bg-white text-ink shadow-sm" : "text-subtle hover:text-ink",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

type StatusFilter = "all" | "free" | "busy" | "provisional";

// Sơ đồ bàn dạng lưới theo khu vực (1A.5.3 đến 1A.5.6); bàn phụ của đơn nhiều bàn hiện "đã gộp"
export function FloorView() {
  const {
    floor,
    can,
    catalog,
    order,
    tapTable,
    startTakeaway,
    startAppOrder,
    selectOrder,
    tableSearchRef,
  } = usePos();
  const [area, setArea] = useState<string>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [q, setQ] = useState("");
  const now = useNow();
  const [wallet, showWallet] = useState(false);
  const bookings = floor.bookings ?? [];
  const due = now ? bookings.filter((b) => Date.parse(b.startAt) <= +now + 1800000) : [];
  const late = now ? due.filter((b) => Date.parse(b.startAt) < +now).length : 0;

  const orders = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);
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
    <div className="flex flex-col gap-4">
      <NoShiftBanner />
      {wallet && <Wallet close={() => showWallet(false)} />}
      {can(P.PAYMENT) && due.length > 0 && (
        <Link
          className="rounded-xl border border-gold-100 bg-gold-50 p-3 text-sm font-semibold text-gold-900"
          href="/quan-ly/dat-ban"
        >
          Đặt bàn · {due.length - late} lượt sắp đến · {late} phiếu quá giờ · Xem lịch
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={startTakeaway}
          className="flex h-12 items-center gap-2 rounded-[12px] border border-gold-100 bg-gold-50 px-4 text-[15px] font-semibold text-gold-900 hover:bg-[#f5ecd9]"
        >
          <ShoppingBag size={17} /> Bán mang về
          <kbd className="hidden rounded-[5px] bg-gold-100 px-1.5 text-[11px] xl:inline">F2</kbd>
        </button>
        {can(P.PAYMENT) && (
          <>
            <Link
              className="rounded-xl border border-line-2 bg-white px-4 py-3 text-sm font-semibold hover:bg-soft"
              href="/quan-ly/dat-ban"
            >
              Đặt bàn
            </Link>
            <button
              className="rounded-xl border border-line-2 bg-white px-4 py-3 text-sm font-semibold hover:bg-soft"
              type="button"
              onClick={() => showWallet(true)}
            >
              Thu nợ, thẻ trả trước
            </button>
          </>
        )}
        {/* Quán chưa khai báo app nào thì không hiện (2.7.1) */}
        {catalog.apps.length ? (
          <button
            type="button"
            onClick={startAppOrder}
            className="flex h-12 items-center gap-2 rounded-[12px] border border-line-2 bg-white px-4 text-[15px] font-semibold hover:bg-sunk"
            data-testid="nut-don-app"
          >
            <Smartphone size={17} /> Đơn từ app
            <kbd className="hidden rounded-[5px] bg-sunk-2 px-1.5 text-[11px] xl:inline">F8</kbd>
          </button>
        ) : null}
        <label className="ml-auto flex h-12 max-w-[260px] min-w-[130px] flex-1 items-center gap-2 rounded-[12px] border border-line-2 bg-white px-3.5">
          <Search size={16} className="text-subtle" />
          <input
            ref={tableSearchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && visible.length === 1) tapTable(visible[0].id);
              if (e.key === "Escape") setQ("");
            }}
            placeholder="Tìm bàn (F4)"
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <ModeToggle />
        <div className="ml-auto flex items-baseline gap-5 text-sm text-subtle">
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
      <div className="flex w-fit flex-wrap gap-1 rounded-[12px] border border-line bg-white p-1">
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
              "flex h-9 items-center gap-2 rounded-[9px] px-3 text-sm font-semibold",
              status === v ? "bg-brand-50 text-brand-700" : "text-ink-2 hover:bg-sunk",
            )}
          >
            <span className={cn("h-2 w-2 rounded-full", dot)} />
            {label} <span className="num text-subtle">{count(v)}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
        {visible.map((t) => {
          const os = t.orderIds.map((id) => orders.get(id)).filter((o): o is FloorOrder => !!o);
          const o = os[0];
          const st = stateOf(t.orderIds);
          const selected = !!order && t.orderIds.includes(order.id);
          const total = os.reduce((s, x) => s + x.total, 0);
          // Bàn phụ của đơn ngồi nhiều bàn (1A.5.4): hiện "đã gộp", tiền nằm ở bàn chính
          const mainId = os.length === 1 && o.tableIds[0] !== t.id ? o.tableIds[0] : null;
          const mainName = mainId ? floor.tables.find((x) => x.id === mainId)?.name : null;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => tapTable(t.id)}
              data-testid={`ban-${t.name}`}
              className={cn(
                "flex min-h-[116px] flex-col rounded-[16px] border p-3.5 text-left transition-colors",
                st === "free" && "border-line bg-white hover:border-line-strong",
                st === "busy" && "border-brand-200 bg-brand-50 hover:border-brand-600",
                st === "provisional" && "border-gold-100 bg-gold-50 hover:border-gold-500",
                mainName && "border-dashed",
                selected && "border-2 border-brand-700 p-[13px]",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xl font-bold">
                  {t.name}
                  {!!t.qrPending && (
                    <span className="ml-1 rounded-md bg-amber-100 px-1.5 py-1 text-xs text-amber-900">
                      QR {t.qrPending}
                    </span>
                  )}
                </span>
                {st === "free" ? (
                  <span className="rounded-[7px] bg-sunk-2 px-2 py-0.5 text-xs font-semibold text-muted">
                    Trống
                  </span>
                ) : mainName ? (
                  <span className="rounded-[7px] bg-info-50 px-2 py-0.5 text-xs font-semibold text-info-700">
                    Đã gộp
                  </span>
                ) : st === "provisional" ? (
                  <span className="rounded-[7px] bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-900">
                    Đã in tạm tính
                  </span>
                ) : (
                  <span className="rounded-[7px] bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">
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
                  <div className="mt-1.5 flex items-center gap-3 text-[13px] text-subtle">
                    <span className="flex items-center gap-1">
                      <Users size={13} /> {os.reduce((s, x) => s + x.guestCount, 0)} khách
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock size={13} /> {formatDuration(minutes(o))}
                    </span>
                  </div>
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1 pt-3">
                    <span className="num text-xl font-bold">{formatMoney(total)}</span>
                    {os.some((x) => x.drafts > 0) ? (
                      <span className="rounded-[6px] bg-warn-100 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-warn-900">
                        chưa gửi
                      </span>
                    ) : os.some((x) => x.pendingWeight) ? (
                      <span className="rounded-[6px] bg-danger-50 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-danger-700">
                        chờ cân
                      </span>
                    ) : null}
                  </div>
                </>
              ) : (
                <span className="mt-auto text-[13px] text-subtle">
                  Chạm để mở bàn · {t.seats} ghế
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
                <div className="mt-2 text-[11px] font-bold tracking-wide text-subtle uppercase">
                  {heading} · {list.length}
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                  {list.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => selectOrder(o.id)}
                      className={cn(
                        "flex min-h-[96px] flex-col rounded-[16px] border border-info-50 bg-white p-3.5 text-left hover:border-info-700",
                        order?.id === o.id && "border-2 border-brand-700 p-[13px]",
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
                          <span className="rounded-[6px] bg-warn-100 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-warn-900">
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
