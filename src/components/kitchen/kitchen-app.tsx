"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Bell, BellOff, LogOut, Search, Settings, WifiOff } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useConnectionStatus, useServerEvents } from "@/lib/client/events";
import { LogoMark } from "@/components/ui/logo";
import { toast } from "@/components/ui/toast";
import type { KitchenAction, KitchenBoard, KitchenItem } from "@/modules/kitchen/shared";
import { inZone, passes, readyGroups, type KitchenFilter } from "@/modules/kitchen/view";
import { Ctx, type KitchenCtx } from "./context";
import { ring, unlockBell, useBellUnlocked, useWakeLock } from "@/lib/client/bell";
import { FONT_PX, useKitchenPrefs, useSeen, type KitchenView } from "./prefs";
import { ItemView, LEVEL_CLS, PriorityView, ReadyColumn, TableView } from "./kitchen-views";
import { SoldOutPanel } from "./sold-out-panel";

// Màn hình bếp (2.3, KE-HOACH 5.2 "Quy tắc màn hình bếp"). Nhận sự kiện tức thời: thu ngân gửi bếp,
// hủy món, nhập cân, mang ra thì màn bếp tải lại trong khoảng một giây.

const EVENTS = [
  "kitchen.tickets",
  "kitchen.items",
  "order.updated",
  "menu.sold_out",
  "tables.changed",
];

function subscribeSecond(cb: () => void) {
  const id = window.setInterval(cb, 1000);
  return () => window.clearInterval(id);
}
const secondNow = () => Math.floor(Date.now() / 1000) * 1000;

const VIEWS: [KitchenView, string][] = [
  ["table", "Theo bàn"],
  ["priority", "Ưu tiên"],
  ["item", "Gộp theo món"],
];

export function KitchenApp({ me }: { me: { name: string; roleName: string } }) {
  const { prefs } = useKitchenPrefs();
  const [board, setBoard] = useState<KitchenBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const clientNow = useSyncExternalStore(subscribeSecond, secondNow, () => 0);
  const nowMs = clientNow + offset;
  const [zone, setZone] = useState("all");
  const [viewSel, setViewSel] = useState<KitchenView | null>(null);
  const [group, setGroup] = useState("all");
  const [table, setTable] = useState("all");
  const [q, setQ] = useState("");
  const [fresh, setFresh] = useState<string[]>([]);
  const [flash, setFlash] = useState("");
  const [busy, setBusy] = useState(false);
  const [soldOutOpen, setSoldOutOpen] = useState(false);
  const [seen, markSeen] = useSeen();
  const bellOn = useBellUnlocked();
  const online = useConnectionStatus();
  useWakeLock(prefs.awake);

  // Cỡ chữ theo cài đặt màn (2.3.9): cả màn tính theo rem nên phóng to đều
  useEffect(() => {
    const el = document.documentElement;
    el.style.fontSize = `${FONT_PX[prefs.font]}px`;
    return () => {
      el.style.fontSize = "";
    };
  }, [prefs.font]);

  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  });
  const known = useRef<{ tickets: Set<string>; cancels: Set<string> } | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    try {
      const t0 = Date.now();
      const b = await apiFetch<KitchenBoard>("/api/kitchen");
      if (my !== seq.current) return;
      setOffset(Date.parse(b.now) - (t0 + Date.now()) / 2);
      // Phiếu mới, báo hủy mới của các khu trên màn này: viền vàng và rung chuông (quyết định 64)
      const p = prefsRef.current;
      const mine = (st: string) => p.zones.length === 0 || p.zones.includes(st);
      const tickets = new Set(
        b.items
          .filter((i) => i.pending > 0 && i.ticketId && mine(i.stationId))
          .map((i) => i.ticketId!),
      );
      const cancels = new Set(
        b.cancels.filter((c) => c.items.some((i) => mine(i.stationId))).map((c) => c.id),
      );
      const k = known.current;
      if (!k) {
        known.current = { tickets, cancels };
      } else {
        const newTickets = [...tickets].filter((t) => !k.tickets.has(t));
        const newCancels = [...cancels].filter((c) => !k.cancels.has(c));
        newTickets.forEach((t) => k.tickets.add(t));
        newCancels.forEach((c) => k.cancels.add(c));
        if (newTickets.length) setFresh((f) => [...new Set([...f, ...newTickets])]);
        if ((newTickets.length || newCancels.length) && p.bell) ring(p.tone);
      }
      setBoard(b);
      setError(null);
    } catch (e) {
      if (my === seq.current) setError(errorMessage(e));
    }
  }, []);

  const timer = useRef<number | undefined>(undefined);
  const schedule = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void load(), 200);
  }, [load]);
  useServerEvents(EVENTS, schedule);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    // Phòng khi mất sự kiện: một phút tải lại một lần
    const id = window.setInterval(() => void load(), 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      window.clearTimeout(timer.current);
    };
  }, [load]);

  const act = useCallback(
    async (action: KitchenAction, itemIds: string[], quantity?: number) => {
      if (!itemIds.length) return;
      setBusy(true);
      try {
        const r = await apiFetch<{ updated: number; skipped: string[] }>("/api/kitchen/items", {
          body: { action, itemIds, quantity },
        });
        setFlash(
          r.skipped.length
            ? `Nhập số cân thực tế của ${r.skipped.join(", ")} trước khi báo xong.`
            : "",
        );
      } catch (e) {
        toast.error("Chưa lưu được", errorMessage(e));
      } finally {
        setBusy(false);
        void load();
      }
    },
    [load],
  );

  const weigh = useCallback(
    async (item: KitchenItem, value: string) => {
      const text = value.trim().replace(",", ".");
      const w = Number(text);
      if (!Number.isFinite(w) || w <= 0) {
        toast.error("Số cân không hợp lệ", "Nhập số kg, ví dụ 1,35");
        return false;
      }
      try {
        await apiFetch(`/api/orders/${item.orderId}/items/${item.id}/weight`, {
          body: { weight: text, version: null },
        });
        setFlash("");
        toast.success(`Đã lưu ${String(w).replace(".", ",")} ${item.unit} ${item.name}`);
        void load();
        return true;
      } catch (e) {
        toast.error("Chưa lưu được số cân", errorMessage(e));
        return false;
      }
    },
    [load],
  );

  const stations = useMemo(() => board?.stations ?? [], [board]);
  const myStations = stations.filter((s) => prefs.zones.length === 0 || prefs.zones.includes(s.id));
  const zoneSel = zone === "all" || myStations.some((s) => s.id === zone) ? zone : "all";
  const view = viewSel ?? prefs.view;
  const items = useMemo(() => board?.items ?? [], [board]);
  const filter: KitchenFilter = { zones: prefs.zones, zone: zoneSel, group, table, q };
  const visible = items.filter((i) => passes(i, filter));
  const inMyZone = (st: string) => inZone(st, { zones: prefs.zones, zone: "all" });

  const present = new Set(items.filter((i) => i.pending > 0).map((i) => i.ticketId));
  const freshSet = new Set(fresh.filter((t) => present.has(t)));

  // Chuông "lặp tới khi xem"
  useEffect(() => {
    if (!prefs.bell || prefs.tone !== "loop" || freshSet.size === 0) return;
    const id = window.setInterval(() => ring("three"), 5000);
    return () => window.clearInterval(id);
  }, [prefs.bell, prefs.tone, freshSet.size]);

  const ctx: KitchenCtx = {
    nowMs,
    prefs,
    fresh: freshSet,
    busy,
    act,
    weigh,
    stationName: (id) => stations.find((s) => s.id === id)?.name ?? "",
  };

  const zoneCount = (id: string) =>
    items.filter((i) => i.pending > 0 && inZone(i.stationId, { zones: prefs.zones, zone: id }))
      .length;
  const forGroups = items.filter((i) => passes(i, { ...filter, group: "all" }) && i.pending > 0);
  const tableOptions = [
    ...new Set(
      items
        .filter((i) => inZone(i.stationId, { zones: prefs.zones, zone: zoneSel }))
        .map((i) => i.where),
    ),
  ].sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
  const nWait = visible.filter((i) => i.pending > 0 && i.status === "SENT").length;
  const nCook = visible.filter((i) => i.pending > 0 && i.status !== "SENT").length;
  const nReady = readyGroups(visible).reduce((s, g) => s + g.items.length, 0);
  const speed = (board?.speed ?? []).filter((s) => inMyZone(s.stationId));
  const speedCount = speed.reduce((s, x) => s + x.count, 0);
  const avgMin = speedCount
    ? Math.round(speed.reduce((s, x) => s + x.seconds, 0) / speedCount / 60)
    : null;

  // Báo hủy của các khu trên màn này; hiện tối đa 3, còn lại gom một dòng (quyết định 61)
  const cancels = (board?.cancels ?? [])
    .filter((c) => !seen[`c:${c.id}`])
    .map((c) => ({ ...c, items: c.items.filter((i) => inMyZone(i.stationId)) }))
    .filter((c) => c.items.length > 0);
  const shownCancels = cancels.slice(0, 3);
  const notices = prefs.notices
    ? (board?.notices ?? []).filter(
        (n) => (n.stationIds.length === 0 || n.stationIds.some(inMyZone)) && !seen[`n:${n.id}`],
      )
    : [];

  const closeSoldOut = useCallback(() => setSoldOutOpen(false), []);

  async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.replace("/dang-nhap");
  }

  return (
    <Ctx.Provider value={ctx}>
      <div className="flex min-h-screen flex-col bg-[#f2f0ea] text-ink">
        <header className="flex flex-wrap items-center gap-3.5 bg-brand-950 px-5 py-2.5 text-white">
          <div className="flex items-center gap-2.5">
            <LogoMark size={34} />
            <div className="leading-tight">
              <div className="text-lg font-bold">Màn hình bếp</div>
              {prefs.name ? <div className="text-xs text-white/70">{prefs.name}</div> : null}
            </div>
          </div>
          <div role="group" aria-label="Khu chế biến" className="flex flex-wrap gap-1.5">
            {[{ id: "all", name: "Tất cả" }, ...myStations].map((z) => {
              const on = zoneSel === z.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setZone(z.id)}
                  className={cn(
                    "flex h-10 items-center gap-2 rounded-[10px] px-3.5 text-sm font-semibold",
                    on ? "bg-white text-brand-950" : "bg-white/10 text-white",
                  )}
                >
                  {z.name}
                  <span
                    className={cn(
                      "num flex h-[1.4rem] min-w-[1.4rem] items-center justify-center rounded-full px-1.5 text-xs text-white",
                      on ? "bg-brand-950" : "bg-white/15",
                    )}
                  >
                    {zoneCount(z.id)}
                  </span>
                </button>
              );
            })}
          </div>
          <div
            role="group"
            aria-label="Cách xem"
            className="flex rounded-[10px] bg-white/10 p-[3px]"
          >
            {VIEWS.map(([v, t]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setViewSel(v)}
                className={cn(
                  "h-9 rounded-[8px] px-3 text-sm font-semibold",
                  view === v ? "bg-white text-brand-950" : "text-white",
                )}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSoldOutOpen(true)}
              className="flex h-10 items-center gap-2 rounded-[10px] border border-gold-500/60 bg-gold-500/15 pr-3 pl-3.5 text-sm font-semibold text-[#f1e3c2]"
            >
              Báo hết món
              {board?.soldOutCount ? (
                <span className="rounded-full bg-gold-500 px-2 py-0.5 text-[0.7rem] font-bold text-brand-950">
                  {board.soldOutCount} đang hết
                </span>
              ) : null}
            </button>
            {freshSet.size > 0 ? (
              <button
                type="button"
                onClick={() => setFresh([])}
                className="kfresh flex h-10 items-center gap-2 rounded-full bg-gold-500 px-3.5 text-sm font-bold text-brand-950"
              >
                <Bell size={16} /> {freshSet.size} phiếu mới · Đã xem
              </button>
            ) : prefs.bell && !bellOn ? (
              <button
                type="button"
                onClick={() => void unlockBell()}
                className="flex h-10 items-center gap-2 rounded-full bg-white px-3.5 text-sm font-bold text-brand-950"
              >
                <BellOff size={16} /> Bật chuông
              </button>
            ) : (
              <span className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-2 text-sm text-[#dcebe3]">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    prefs.bell ? "bg-[#5fd49b]" : "bg-white/40",
                  )}
                />
                {prefs.bell ? "Chuông bật" : "Chuông tắt"}
              </span>
            )}
            <Link
              href="/bep/cai-dat"
              aria-label="Cài đặt màn hình bếp"
              title="Cài đặt màn hình bếp"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-white/10 text-white"
            >
              <Settings size={19} />
            </Link>
            <span className="num text-2xl font-bold">
              {clientNow ? formatTime(new Date(nowMs)) : ""}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              title={`${me.name} · ${me.roleName}. Đổi người dùng`}
              className="flex h-10 items-center gap-2 rounded-[10px] bg-white/10 px-3 text-sm font-semibold text-white"
            >
              <LogOut size={16} /> {me.name}
            </button>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2.5 px-5 pt-3.5">
          <label className="flex h-10 flex-[0_1_18rem] items-center gap-2 rounded-[12px] border border-line-2 bg-white px-3">
            <Search size={16} className="text-subtle" />
            <input
              aria-label="Tìm món hoặc bàn"
              placeholder="Tìm món hoặc bàn…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>
          <div role="group" aria-label="Nhóm món" className="flex flex-wrap gap-1.5">
            {[{ id: "all", name: "Tất cả nhóm" }, ...(board?.categories ?? [])].map((g) => {
              const on = group === g.id;
              const n = forGroups.filter((i) => g.id === "all" || i.categoryId === g.id).length;
              // Nhóm không có món chờ ở khu đang xem thì ẩn cho gọn
              if (!n && !on && g.id !== "all") return null;
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setGroup(g.id)}
                  className={cn(
                    "h-9 rounded-full border px-3 text-sm font-semibold",
                    on ? "border-brand-950 bg-brand-950 text-white" : "border-line-2 bg-white",
                  )}
                >
                  {g.name}{" "}
                  <span className={cn("num font-medium", on ? "text-[#cfe0d8]" : "text-subtle")}>
                    {n}
                  </span>
                </button>
              );
            })}
          </div>
          <label className="ml-auto flex items-center gap-2 text-sm text-muted">
            Bàn
            <select
              aria-label="Lọc theo bàn"
              value={table}
              onChange={(e) => setTable(e.target.value)}
              className="h-10 rounded-[10px] border border-line-2 bg-white px-2.5 text-sm text-ink"
            >
              <option value="all">Tất cả bàn</option>
              {tableOptions.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
              {table !== "all" && !tableOptions.includes(table) ? (
                <option value={table}>{table}</option>
              ) : null}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-5 pt-3">
          {(
            [
              ["Chờ làm", nWait],
              ["Đang làm", nCook],
              ["Chờ mang ra", nReady],
            ] as const
          ).map(([t, n]) => (
            <span
              key={t}
              className="rounded-[12px] border border-line bg-white px-3.5 py-2 text-sm text-muted"
            >
              {t} <b className="num text-base text-ink">{n}</b>
            </span>
          ))}
          <span className="rounded-[12px] border border-line bg-white px-3.5 py-2 text-sm text-muted">
            Ra món trung bình{" "}
            <b className="num text-base text-ink">
              {avgMin === null ? "chưa có" : avgMin < 1 ? "dưới 1 phút" : `${avgMin} phút`}
            </b>
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-3.5 text-xs text-muted">
            {(
              [
                ["ok", `Dưới ${prefs.yellow} phút`],
                ["slow", `${prefs.yellow} – ${prefs.red} phút`],
                ["late", `Quá ${prefs.red} phút`],
              ] as const
            ).map(([k, t]) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className={cn("h-3 w-3 rounded-[3px]", LEVEL_CLS[k])} />
                {t}
              </span>
            ))}
          </span>
        </div>

        <div className="flex flex-1 flex-wrap items-start gap-5 px-5 pt-3.5 pb-5">
          <main className="flex min-w-0 flex-[999_1_36rem] flex-col gap-3">
            {online === "offline" ? (
              <div
                role="alert"
                className="flex items-center gap-2.5 rounded-[12px] border border-danger-100 bg-danger-50 px-3.5 py-2.5 text-sm font-semibold text-danger-700"
              >
                <WifiOff size={16} /> Mất kết nối máy chủ quán, đang thử nối lại. Món mới chưa hiện
                được tới khi có mạng.
              </div>
            ) : null}
            {error ? (
              <div
                role="alert"
                className="rounded-[12px] border border-danger-100 bg-danger-50 px-3.5 py-2.5 text-sm font-semibold text-danger-700"
              >
                {error}
              </div>
            ) : null}
            {flash ? (
              <div
                role="status"
                className="rounded-[12px] border border-[#efc57a] bg-warn-50 px-3.5 py-2.5 text-sm font-semibold text-warn-900"
              >
                {flash}
              </div>
            ) : null}
            {shownCancels.map((c) => (
              <div
                key={c.id}
                role="alert"
                className="flex flex-wrap items-center gap-3.5 rounded-[14px] border-2 border-danger-600 bg-[#fdf1ef] px-4 py-2.5"
              >
                <span className="rounded-[8px] bg-danger-600 px-2.5 py-1 text-sm font-bold text-white">
                  {c.wholeOrder ? "HỦY ĐƠN" : "HỦY MÓN"}
                </span>
                <span className="min-w-[15rem] flex-1 text-base">
                  <b>
                    {c.where} ·{" "}
                    {c.items
                      .map(
                        (i) =>
                          `${i.byWeight ? `${String(i.quantity).replace(".", ",")} ${i.unit}` : i.quantity} ${i.name}`,
                      )
                      .join(", ")}
                  </b>
                  <span className="text-muted">
                    {" · "}
                    {[
                      c.items[0].parent ? `thuộc ${c.items[0].parent}` : null,
                      c.reason,
                      [c.by ? `${c.by} hủy` : null, c.approvedBy ? `${c.approvedBy} duyệt` : null]
                        .filter(Boolean)
                        .join(", "),
                      formatTime(c.at),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => markSeen([`c:${c.id}`])}
                  className="h-10 rounded-[10px] bg-danger-600 px-4 text-sm font-bold text-white"
                >
                  Đã xem
                </button>
              </div>
            ))}
            {cancels.length > shownCancels.length ? (
              <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-danger-100 bg-[#fdf1ef] px-4 py-2 text-sm font-semibold text-danger-700">
                <span className="flex-1">
                  Còn {cancels.length - shownCancels.length} báo hủy cũ hơn.
                </span>
                <button
                  type="button"
                  onClick={() => markSeen(cancels.map((c) => `c:${c.id}`))}
                  className="h-9 rounded-[10px] border border-danger-100 bg-white px-3 text-sm font-bold text-danger-700"
                >
                  Đã xem tất cả
                </button>
              </div>
            ) : null}
            {notices.map((n) => (
              <div
                key={n.id}
                className="flex flex-wrap items-center gap-3.5 rounded-[14px] border border-[#a9c0e6] bg-[#f2f6fc] px-4 py-2.5"
              >
                <span className="rounded-[8px] bg-info-700 px-2.5 py-1 text-sm font-bold text-white">
                  CHUYỂN BÀN
                </span>
                <span className="min-w-[15rem] flex-1 text-base">
                  {n.message}{" "}
                  <span className="text-muted">
                    · món đang làm giữ nguyên ·{" "}
                    {[n.by, formatTime(n.at)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => markSeen([`n:${n.id}`])}
                  className="h-10 rounded-[10px] border border-[#a9c0e6] bg-white px-4 text-sm font-bold text-[#1f447f]"
                >
                  Đã xem
                </button>
              </div>
            ))}
            {!board && !error ? (
              <p className="p-12 text-center text-base text-subtle">Đang tải món…</p>
            ) : board ? (
              view === "priority" ? (
                <PriorityView items={visible} />
              ) : view === "item" ? (
                <ItemView items={visible} />
              ) : (
                <TableView items={visible} />
              )
            ) : null}
          </main>
          {prefs.ready ? <ReadyColumn items={visible} /> : null}
        </div>
      </div>
      {soldOutOpen ? (
        <SoldOutPanel stations={stations} zones={prefs.zones} onClose={closeSoldOut} />
      ) : null}
    </Ctx.Provider>
  );
}
