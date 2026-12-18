"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Bell, Check, RotateCcw, X } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { ring, useBellUnlocked } from "@/lib/client/bell";
import { useServerEvents } from "@/lib/client/events";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import {
  NOTICE_STATUS_LABEL,
  needsAttention,
  type NoticeStatus,
  type NoticeView,
} from "@/modules/notifications/shared";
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

export function NoticeBell() {
  const [list, setList] = useState<NoticeView[]>([]);
  const [open, setOpen] = useState(false);
  // Dòng nhắc nằm dưới chuông, không nằm góc dưới màn hình: chỗ đó là nút Gửi bếp, Thanh toán
  const [flash, setFlash] = useState<{ title: string; body: string | null } | null>(null);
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
          setFlash(
            fresh.length === 1
              ? { title: fresh[0].title, body: fresh[0].body }
              : {
                  title: `${fresh.length} thông báo mới từ bếp`,
                  body: fresh.map((n) => n.title).join("; "),
                },
          );
          window.clearTimeout(flashTimer.current);
          flashTimer.current = window.setTimeout(() => setFlash(null), FLASH_MS);
        }
        if (live.current.bell) ring("one");
      }
      setList(notices);
      if (live.current.open) markNoticesSeen(notices.map((n) => n.id));
    } catch {
      /* mạng chập chờn: lần sau tải lại */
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
    setFlash(null);
    setOpen(true);
  }

  const unread = list.filter((n) => needsAttention(n) && !seen.includes(n.id)).length;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? `Thông báo, ${unread} mới` : "Thông báo"}
        onClick={() => (open ? setOpen(false) : show())}
        className={cn(
          "relative flex h-11 w-11 items-center justify-center rounded-[12px]",
          open ? "bg-white/25" : "bg-white/10 hover:bg-white/15",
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
      <div aria-live="polite">
        {flash && !open ? (
          <button
            type="button"
            onClick={show}
            className="animate-pop absolute top-[54px] right-0 flex w-[340px] max-w-[calc(100vw-24px)] items-start gap-3 rounded-[14px] border border-line bg-white px-4 py-3 text-left text-ink shadow-pop"
          >
            <Bell size={18} className="mt-0.5 shrink-0 text-brand-700" />
            <span className="min-w-0">
              <span className="block text-sm font-bold">{flash.title}</span>
              {flash.body ? (
                <span className="mt-0.5 line-clamp-2 block text-[13px] text-subtle">
                  {flash.body}
                </span>
              ) : null}
            </span>
          </button>
        ) : null}
      </div>
      {open ? <NoticePanel list={list} reload={load} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function NoticePanel({
  list,
  reload,
  onClose,
}: {
  list: NoticeView[];
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const waiting = list.filter((n) => n.status === "waiting").length;
  return (
    <section
      role="dialog"
      aria-label="Thông báo"
      className="absolute top-[54px] right-0 flex max-h-[calc(100vh-90px)] w-[420px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[18px] border border-line bg-white text-ink shadow-pop"
    >
      <div className="flex items-center gap-2.5 border-b border-line-soft px-4 py-3.5">
        <h2 className="flex-1 text-base font-bold">Thông báo</h2>
        {waiting ? (
          <span className="text-xs text-subtle">{waiting} thông báo chờ mang ra</span>
        ) : null}
        <button
          type="button"
          aria-label="Đóng thông báo"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-sunk text-muted"
        >
          <X size={16} />
        </button>
      </div>
      {list.length ? (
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
      <p className="border-t border-line-soft bg-soft px-4 py-2.5 text-xs text-subtle">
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
    <li className="flex gap-3 border-t border-line-soft p-3 first:border-0">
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
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void served()}
              className="h-10 rounded-[10px] bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              Đã mang ra
            </button>
            {n.orderOpen && n.orderId ? (
              <button
                type="button"
                onClick={() => {
                  selectOrder(n.orderId);
                  onClose();
                }}
                className="h-10 rounded-[10px] border border-line-2 px-4 text-sm font-semibold hover:bg-sunk"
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
