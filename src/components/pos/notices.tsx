"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Bell, Check, RotateCcw, X } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { ring, useBellUnlocked } from "@/lib/client/bell";
import { useServerEvents } from "@/lib/client/events";
import { ServeButton } from "@/components/ui/serve-button";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import {
  NOTICE_STATUS_LABEL,
  needsAttention,
  type NoticeStatus,
  type NoticeView,
} from "@/modules/notifications/shared";
import { PaymentCallList, usePaymentCalls } from "./payment-requests";
import { usePos } from "./pos-app";
import { isNoticeSeen, markNoticesSeen, usePosPrefs, useSeenNotices } from "./prefs";

// Thông báo từ bếp trên thu ngân (2.5.2; KE-HOACH 5.2 "Quy tắc thông báo từ bếp trên thu ngân"):
// chuông trên thanh trên cùng, dòng nhắc và một tiếng chuông khi bếp báo món xong, hết món.

const EVENTS = [
  "notice.created",
  "kitchen.items",
  "order.updated",
  "tables.changed",
  "menu.sold_out",
];

/** Dòng nhắc tự ẩn sau 6 giây; thông báo vẫn nằm trong danh sách. */
const FLASH_MS = 6_000;

const TONES: Record<NoticeStatus, Tone> = {
  waiting: "amber",
  served: "green",
  returned: "gray",
  undone: "gray",
  cancelled: "red",
  closed: "gray",
  soldout: "red",
  reopened: "green",
  info: "gray",
};

const KINDS = {
  KITCHEN_READY: { icon: Check, cls: "bg-brand-100 text-brand-700" },
  SOLD_OUT: { icon: Ban, cls: "bg-danger-50 text-danger-700" },
  BACK_ON_SALE: { icon: RotateCcw, cls: "bg-brand-100 text-brand-700" },
} as const;

type SyncState = "loading" | "ready" | "error";

export function NoticeBell() {
  const [list, setList] = useState<NoticeView[]>([]);
  const [open, setOpen] = useState(false);
  // Giữ lời nhắc cạnh chuông để không che đơn và nút thu tiền.
  const [sync, setSync] = useState<SyncState>("loading");
  const [flashIds, setFlashIds] = useState<string[]>([]);
  const active = list.filter((n) => flashIds.includes(n.id) && needsAttention(n));
  const flash =
    active.length === 0
      ? null
      : active.length === 1
        ? active[0]
        : {
            title: `${active.length} thông báo mới từ bếp`,
            body: active.map((n) => n.title).join(", "),
          };
  const [prefs] = usePosPrefs();
  const seen = useSeenNotices();
  const ref = useRef<HTMLDivElement>(null);
  const live = useRef({ bell: prefs.noticeBell, open });
  const known = useRef<Set<string> | null>(null);
  const seq = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  useBellUnlocked(); // chạm lần đầu vào trang là bật được tiếng

  useEffect(() => {
    live.current = { bell: prefs.noticeBell, open };
  });

  const load = useCallback(async () => {
    const my = ++seq.current;
    try {
      const { notices } = await apiFetch<{ notices: NoticeView[] }>("/api/pos/notices");
      if (my !== seq.current) return;
      const before = known.current;
      known.current = new Set([...(before ?? []), ...notices.map((n) => n.id)]);
      // Lần tải đầu chỉ đếm số; sau đó mới nhắc và kêu (quyết định 69)
      const fresh = before
        ? notices.filter((n) => !before.has(n.id) && !isNoticeSeen(n.id) && needsAttention(n))
        : [];
      if (fresh.length) {
        if (!live.current.open) {
          setFlashIds(fresh.map((n) => n.id));
          window.clearTimeout(flashTimer.current);
          flashTimer.current = window.setTimeout(() => setFlashIds([]), FLASH_MS);
        }
        if (live.current.bell) ring("one");
      }
      setList(notices);
      setSync("ready");
      if (live.current.open) markNoticesSeen(notices.map((n) => n.id));
    } catch {
      if (my === seq.current) setSync("error");
    }
  }, []);

  useServerEvents(EVENTS, () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void load(), 300);
  });

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(timer.current);
      window.clearTimeout(flashTimer.current);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  function show() {
    markNoticesSeen(list.map((n) => n.id));
    setFlashIds([]);
    setOpen(true);
    // Hai lượt cùng món có thể đến nhanh hơn nhịp gộp sự kiện (300 ms).
    // Khi mở chuông, chỉ cho thao tác trên danh sách vừa đọc từ máy chủ.
    window.clearTimeout(timer.current);
    setSync("loading");
    void load();
  }

  const unread =
    usePaymentCalls().filter((r) => r.status === "PENDING").length +
    list.filter((n) => needsAttention(n) && !seen.includes(n.id)).length;

  return (
    <div className="relative flex items-center gap-2" ref={ref}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? `Thông báo, ${unread} mới` : "Thông báo"}
        onClick={() => (open ? setOpen(false) : show())}
        className={cn(
          "relative flex h-11 w-11 items-center justify-center rounded-[12px]",
          open ? "bg-brand-100 text-brand-800" : "text-ink-2 hover:bg-sunk",
        )}
      >
        <Bell size={19} />
        {unread ? (
          <span
            aria-hidden
            className="num absolute top-1 right-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-danger-600 px-1 text-[11px] leading-none font-bold text-white"
          >
            {unread}
          </span>
        ) : null}
      </button>
      <div aria-live="polite" className="order-first empty:hidden">
        {flash && !open ? (
          <button
            type="button"
            onClick={show}
            className="pos-flash animate-fade flex h-12 w-[clamp(172px,18vw,300px)] flex-col justify-center rounded-ctl bg-brand-50 px-3 text-left text-brand-800 hover:bg-brand-100"
          >
            <span className="min-w-0 w-full">
              <span className="block truncate text-[13px] font-semibold" title={flash.title}>
                {flash.title}
              </span>
              {flash.body ? (
                <span className="block truncate text-xs text-subtle">{flash.body}</span>
              ) : null}
            </span>
          </button>
        ) : null}
      </div>
      {open ? (
        <NoticePanel
          list={list}
          sync={sync}
          retry={show}
          reload={load}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

function NoticePanel({
  list,
  sync,
  retry,
  reload,
  onClose,
}: {
  list: NoticeView[];
  sync: SyncState;
  retry: () => void;
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const waiting = list.filter((n) => n.status === "waiting").length;
  return (
    <section
      role="dialog"
      aria-label="Thông báo"
      className="pos-popover top-[54px] right-0 flex w-[420px] flex-col overflow-hidden"
    >
      <div className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-2">
        <h2 className="flex-1 text-base font-bold">Thông báo</h2>
        {sync === "ready" && waiting ? (
          <span className="text-xs text-subtle">{waiting} thông báo chờ mang ra</span>
        ) : null}
        <button
          type="button"
          aria-label="Đóng thông báo"
          onClick={onClose}
          className="grid size-10 shrink-0 place-items-center rounded-ctl text-muted hover:bg-sunk"
        >
          <X size={16} />
        </button>
      </div>
      <PaymentCallList close={onClose} />
      {sync === "loading" ? (
        <p role="status" className="p-5 text-sm text-subtle">
          Đang cập nhật thông báo…
        </p>
      ) : sync === "error" ? (
        <div className="flex items-center justify-between gap-4 p-4 text-sm">
          <span role="alert">Chưa tải được thông báo mới</span>
          <button
            type="button"
            onClick={retry}
            className="min-h-10 rounded-ctl border border-line-2 px-3 font-semibold hover:bg-sunk"
          >
            Thử lại
          </button>
        </div>
      ) : list.length ? (
        <ul className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2">
          {list.map((n) => (
            <NoticeRow key={n.id} notice={n} reload={reload} onClose={onClose} />
          ))}
        </ul>
      ) : (
        <p className="px-4 py-10 text-center text-sm text-subtle">
          Chưa có thông báo nào trong ngày.
        </p>
      )}
      <p className="shrink-0 border-t border-line-soft bg-soft px-4 py-2.5 text-xs text-subtle">
        Bếp báo món xong, hết món thì hiện ở đây. Tắt tiếng chuông ở Tùy chọn hiển thị.
      </p>
    </section>
  );
}

function NoticeRow({
  notice: n,
  reload,
  onClose,
}: {
  notice: NoticeView;
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const { selectOrder } = usePos();
  const [busy, setBusy] = useState(false);
  const { icon: Icon, cls } = KINDS[n.kind];
  const done = n.kind === "KITCHEN_READY" && n.status !== "waiting";

  async function served() {
    setBusy(true);
    try {
      await apiFetch(`/api/pos/notices/${n.id}/served`, { method: "POST" });
    } catch (e) {
      toast.error("Chưa đánh dấu được", errorMessage(e));
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <li className="flex gap-3 wrap-anywhere border-t border-line-soft p-3 first:border-0">
      <span
        aria-hidden
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]",
          done ? "bg-sunk-2 text-faint" : cls,
        )}
      >
        <Icon size={18} strokeWidth={2.4} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <b className={cn("flex-1 text-sm", done && "font-semibold text-subtle")}>{n.title}</b>
          <span className="num text-xs text-subtle">{formatTime(n.at)}</span>
        </div>
        {n.body ? <p className="mt-0.5 text-[13px] text-subtle">{n.body}</p> : null}
        {n.status !== "info" ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={TONES[n.status]}>{NOTICE_STATUS_LABEL[n.status]}</Badge>
            {n.movedTo ? <Badge tone="blue">Nay ở {n.movedTo}</Badge> : null}
          </div>
        ) : null}
        {n.status === "waiting" ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <ServeButton disabled={busy} onClick={() => void served()} />
            {n.orderOpen && n.orderId ? (
              <button
                type="button"
                onClick={() => {
                  selectOrder(n.orderId);
                  onClose();
                }}
                className="min-h-9 rounded-ctl border border-line-2 px-3 text-[13px] font-medium hover:bg-sunk pointer-coarse:min-h-11"
              >
                Mở đơn
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
