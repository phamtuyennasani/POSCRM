"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  ChevronDown,
  Keyboard,
  ReceiptText,
  Lock,
  LogOut,
  QrCode,
  Plus,
  Printer,
  Search,
  Settings2,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/ui/logo";
import { lockScreen } from "@/components/auth/idle-lock";
import { apiFetch } from "@/lib/client/api";
import { useConnectionStatus } from "@/lib/client/events";
import { useNow } from "@/lib/client/clock";
import { formatDuration, formatMoney } from "@/lib/format";
import { initials, matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { ADMIN_PERMISSIONS } from "@/components/admin/nav";
import { P } from "@/modules/auth/permissions";
import { usePos } from "./pos-app";
import { ShiftChip } from "./shift-dialogs";
import { GuestInbox } from "./guest-inbox";
import { NoticeBell } from "./notices";
import { orderLabel, type FloorOrder } from "./types";

// Thanh trên cùng (1A.5.1, 1A.5.2, 1A.5.20): thẻ 4 đơn gần nhất, danh sách mọi đơn đang mở,
// trạng thái kết nối máy chủ, máy in lỗi, chuông thông báo từ bếp (2.5.2), menu người dùng.
export function TopBar() {
  const {
    floor,
    order,
    recentIds,
    selectOrder,
    focusMenuSearch,
    focusTableSearch,
    printers,
    setDialog,
    me,
  } = usePos();
  const [listOpen, setListOpen] = useState(false);
  const status = useConnectionStatus();
  const open = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);
  const tabs = recentIds.filter((id) => open.has(id)).slice(0, 4);
  if (order && !tabs.includes(order.id) && open.has(order.id)) tabs.splice(3, 1, order.id);
  const rest = floor.orders.length - tabs.length;
  const broken = printers.filter((p) => !p.ok);

  return (
    <header className="relative z-40 flex h-[60px] shrink-0 items-center gap-2 bg-brand-950 px-3 text-white lg:gap-3 lg:px-5">
      <div className="flex shrink-0 items-center gap-2.5 pr-1 lg:pr-3">
        <LogoMark size={36} />
        <span className="hidden text-[17px] font-bold xl:inline">PosCRM</span>
      </div>
      <nav className="flex min-w-0 items-center gap-1.5" aria-label="Đơn đang mở">
        {tabs.map((id) => {
          const o = open.get(id)!;
          const active = order?.id === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => selectOrder(id)}
              title={orderLabel(o, floor)}
              className={cn(
                "flex h-9 max-w-[150px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-sm font-semibold",
                active ? "bg-white text-ink" : "bg-white/10 text-white hover:bg-white/15",
              )}
            >
              {/* Thẻ hẹp: đơn app chỉ ghi mã đơn để không bị cắt mất mã */}
              <span className="truncate">
                {o.appOrderCode ?? orderLabel(o, floor)}
                {o.qrPending ? " · QR " + o.qrPending : ""}
              </span>
              {o.drafts > 0 ? (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-warn-500"
                  title="Có món chưa gửi bếp"
                />
              ) : null}
              {o.provisional ? (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-gold-500"
                  title="Đã in tạm tính"
                />
              ) : null}
            </button>
          );
        })}
        <div className="relative">
          <button
            type="button"
            onClick={() => setListOpen((v) => !v)}
            aria-expanded={listOpen}
            className={cn(
              "flex h-9 shrink-0 items-center gap-1 rounded-[10px] px-3 text-sm font-semibold",
              listOpen ? "bg-white text-ink" : "bg-white/10 hover:bg-white/15",
            )}
          >
            {rest > 0 ? `+${rest} đơn` : `${floor.orders.length} đơn`}
            <ChevronDown size={15} />
          </button>
          {listOpen ? <AllOrders onClose={() => setListOpen(false)} /> : null}
        </div>
        <button
          type="button"
          aria-label="Về phòng bàn để mở đơn mới"
          title="Mở bàn mới"
          onClick={() => focusTableSearch()}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-white/40 hover:bg-white/10"
        >
          <Plus size={17} />
        </button>
      </nav>
      <button
        type="button"
        onClick={focusMenuSearch}
        className="ml-auto hidden h-10 w-[220px] items-center gap-2 rounded-[11px] bg-white/10 px-3 text-sm text-white/60 hover:bg-white/15 xl:flex"
      >
        <Search size={16} />
        <span className="flex-1 text-left">Tìm món…</span>
        <kbd className="rounded-[5px] bg-white/15 px-1.5 text-[11px] text-white/80">F3</kbd>
      </button>
      <div className={cn("flex items-center gap-2", "ml-auto xl:ml-0")}>
        <ShiftChip />
        {broken.length ? (
          <button
            type="button"
            onClick={() => setDialog({ kind: "printers" })}
            className="flex h-9 items-center gap-1.5 rounded-full bg-warn-100 px-3 text-[13px] font-semibold text-warn-900"
          >
            <Printer size={15} />
            <span className="hidden lg:inline">Máy in lỗi:</span>{" "}
            {broken.map((p) => p.name).join(", ")}
          </button>
        ) : null}
        <span
          className={cn(
            "hidden h-9 items-center gap-2 rounded-full px-3 text-[13px] lg:flex",
            status === "online" ? "bg-white/10 text-white/85" : "bg-danger-50 text-danger-700",
          )}
          title="Kết nối tới máy chủ trong quán"
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              status === "online" ? "bg-brand-600" : "bg-danger-600",
            )}
          />
          {status === "online"
            ? "Máy chủ quán · Trực tuyến"
            : status === "connecting"
              ? "Đang kết nối…"
              : "Mất kết nối máy chủ"}
        </span>
        <GuestInbox />
        <NoticeBell />
        <UserMenu
          name={me.name}
          roleName={me.roleName}
          canAdmin={ADMIN_PERMISSIONS.some((p) => me.grants[p])}
          canReport={!!me.grants[P.REPORT]}
        />
      </div>
    </header>
  );
}

function UserMenu({
  name,
  roleName,
  canAdmin,
  canReport,
}: {
  name: string;
  roleName: string;
  canAdmin: boolean;
  canReport: boolean;
}) {
  const { setDialog } = usePos();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const item =
    "flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2.5 text-left text-sm font-semibold text-ink hover:bg-sunk";
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 items-center gap-2 rounded-[12px] bg-white/10 py-1 pr-2.5 pl-1.5 hover:bg-white/15"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold-500 text-sm font-bold text-brand-950">
          {initials(name)}
        </span>
        <span className="hidden text-left leading-tight lg:block">
          <span className="block text-sm font-semibold">{name}</span>
          <span className="block text-[11px] text-white/70">{roleName}</span>
        </span>
        <ChevronDown size={15} className="text-white/70" />
      </button>
      {open ? (
        <div className="absolute top-12 right-0 w-[240px] rounded-[14px] border border-line bg-white p-1.5 text-ink shadow-pop">
          <Link href="/phieu-luong" className={item}>
            <ReceiptText size={16} /> Phiếu lương của tôi
          </Link>
          <Link href="/cham-ca" className={item}>
            <QrCode size={16} /> Chấm công tại quầy
          </Link>
          {canAdmin ? (
            <Link href="/quan-ly" className={item}>
              <Settings2 size={16} /> Trang quản lý
            </Link>
          ) : null}
          {canReport ? (
            <>
              <Link href="/quan-ly/hoa-don" className={item}>
                <ReceiptText size={16} /> Hóa đơn, in lại
              </Link>
              <Link href="/quan-ly/bao-cao" className={item}>
                <BarChart3 size={16} /> Báo cáo
              </Link>
            </>
          ) : null}
          <button
            type="button"
            className={item}
            onClick={() => (setOpen(false), setDialog({ kind: "listed-price" }))}
            data-testid="sua-gia-niem-yet"
          >
            <Tag size={16} /> Sửa giá niêm yết
          </button>
          <button
            type="button"
            className={item}
            onClick={() => (setOpen(false), setDialog({ kind: "prefs" }))}
          >
            <SlidersHorizontal size={16} /> Tùy chọn hiển thị
          </button>
          <button
            type="button"
            className={item}
            onClick={() => (setOpen(false), setDialog({ kind: "help" }))}
          >
            <Keyboard size={16} /> Phím tắt <kbd className="ml-auto text-xs text-subtle">?</kbd>
          </button>
          <button type="button" className={item} onClick={() => void lockScreen()}>
            <Lock size={16} /> Khóa màn hình{" "}
            <kbd className="ml-auto text-xs text-subtle">Ctrl L</kbd>
          </button>
          <button
            type="button"
            className={cn(item, "text-danger-700")}
            onClick={async () => {
              await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
              window.location.replace("/dang-nhap");
            }}
          >
            <LogOut size={16} /> Đăng xuất
          </button>
        </div>
      ) : null}
    </div>
  );
}

// Danh sách mọi đơn đang mở (1A.5.20): chia tại bàn, mang về; tìm theo bàn, khu
function AllOrders({ onClose }: { onClose: () => void }) {
  const { floor, order, selectOrder, focusTableSearch } = usePos();
  const [q, setQ] = useState("");
  const now = useNow();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) =>
      !ref.current?.parentElement?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const areaOf = (o: FloorOrder) => {
    const t = floor.tables.find((x) => x.id === o.tableIds[0]);
    return floor.areas.find((a) => a.id === t?.areaId)?.name ?? "";
  };
  const list = floor.orders.filter((o) =>
    matchesSearch(`${orderLabel(o, floor)} ${areaOf(o)} ${o.code}`, q),
  );
  const groups: [string, FloorOrder[]][] = [
    ["Tại bàn", list.filter((o) => o.type === "DINE_IN")],
    ["Mang về", list.filter((o) => o.type !== "DINE_IN" && !o.appOrderCode)],
    ["Đơn từ app", list.filter((o) => o.appOrderCode)],
  ];
  return (
    <div
      ref={ref}
      className="absolute top-11 left-0 flex max-h-[calc(100vh-90px)] w-[440px] flex-col rounded-[16px] border border-line bg-white text-ink shadow-pop"
    >
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <h2 className="text-[17px] font-bold">{floor.orders.length} đơn đang mở</h2>
        <button
          type="button"
          aria-label="Đóng"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-sunk"
        >
          <X size={16} />
        </button>
      </div>
      <div className="px-4">
        <label className="flex h-11 items-center gap-2 rounded-[11px] border border-line-2 px-3">
          <Search size={16} className="text-subtle" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm bàn, khu vực, đơn mang về, mã đơn app…"
            className="h-full flex-1 bg-transparent text-sm outline-none"
          />
        </label>
      </div>
      <div className="thin-scroll mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map(([title, items]) =>
          items.length ? (
            <div key={title} className="mt-2">
              <div className="px-2 pb-1 text-[11px] font-bold tracking-wide text-subtle uppercase">
                {title} · {items.length}
              </div>
              {items.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    selectOrder(o.id);
                    onClose();
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-[10px] px-2.5 py-2.5 text-left hover:bg-sunk",
                    order?.id === o.id && "bg-brand-50",
                  )}
                >
                  <span>
                    <span className="flex items-center gap-1.5 font-semibold">
                      {orderLabel(o, floor)}
                      {o.qrPending ? " · QR " + o.qrPending : ""}
                      {o.provisional ? (
                        <span className="rounded-[6px] bg-gold-50 px-1.5 text-[11px] text-gold-900">
                          Đã in tạm tính
                        </span>
                      ) : null}
                      {o.drafts ? (
                        <span className="rounded-[6px] bg-warn-50 px-1.5 text-[11px] text-warn-900">
                          {o.drafts} món chưa gửi
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-xs text-subtle">
                      {[areaOf(o), o.type === "DINE_IN" ? `${o.guestCount} khách` : o.code]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="num block font-semibold">{formatMoney(o.total)}</span>
                    <span className="block text-xs text-subtle">
                      {now
                        ? formatDuration((now.getTime() - new Date(o.openedAt).getTime()) / 60_000)
                        : ""}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : null,
        )}
        {list.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-subtle">Không có đơn nào khớp</p>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line-soft px-4 py-3 text-xs text-subtle">
        <span>Thanh trên giữ 4 đơn mở gần nhất; đơn cũ hơn nằm trong danh sách này.</span>
        <button
          type="button"
          className="shrink-0 text-sm font-semibold text-brand-700"
          onClick={() => {
            focusTableSearch();
            onClose();
          }}
        >
          Sơ đồ bàn
        </button>
      </div>
    </div>
  );
}
