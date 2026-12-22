"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ClipboardList,
  UserRoundCheck,
  ArrowRightLeft,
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
import { lockScreen, signOut } from "@/components/auth/idle-lock";
import { useConnectionStatus, useServerEvents } from "@/lib/client/events";
import { useApi } from "@/lib/client/use-api";
import { toast } from "@/components/ui/toast";
import { DEVICE_EVENTS } from "@/components/auth/device-list";
import type { DeviceList } from "@/modules/auth/devices";
import { useNow } from "@/lib/client/clock";
import { formatDuration, formatMoney } from "@/lib/format";
import { initials, matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { ADMIN_PERMISSIONS } from "@/components/admin/nav";
import { canLeadShift, isAdmin, isPosOnly, P } from "@/modules/auth/permissions";
import { usePrintQueue } from "./held-tickets";
import { usePos } from "./pos-app";
import { QuickProductSearch } from "./quick-product-search";
import { ShiftChip } from "./shift-dialogs";
import { GuestInbox } from "./guest-inbox";
import { NoticeBell } from "./notices";
import { orderLabel, type FloorOrder } from "./types";

const DutyDialog = dynamic(() => import("./duty-dialog"));
const ShiftTools = dynamic(() => import("./shift-tools"));

// Thanh trên cùng (1A.5.1, 1A.5.2, 1A.5.20): thẻ 4 đơn gần nhất, danh sách mọi đơn đang mở,
// trạng thái kết nối máy chủ, máy in lỗi, chuông thông báo từ bếp (2.5.2), menu người dùng.
export function TopBar() {
  const { floor, order, recentIds, mode, selectOrder, focusTableSearch, printers, setDialog, me } =
    usePos();
  const [tools, showTools] = useState(false);
  const waiting = useWaitingDevices();
  const [duty, showDuty] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const status = useConnectionStatus();
  const open = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);
  // Chừa chỗ cho danh sách đơn và nút mở bàn. Các đơn không đủ chỗ vẫn có trong danh sách.
  const nav = useRef<HTMLElement>(null);
  const [slots, setSlots] = useState(4);
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setSlots(Math.max(0, Math.min(4, Math.floor((entry.contentRect.width - 135) / 82))));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const recent = recentIds.filter((id) => open.has(id));
  const tabs = recent.slice(0, slots);
  if (slots && order && !tabs.includes(order.id) && open.has(order.id))
    tabs.splice(slots - 1, 1, order.id);
  const rest = floor.orders.length - tabs.length;
  const broken = printers.filter((p) => !p.ok);
  const held = usePrintQueue().data?.held.length ?? 0;

  return (
    <header className="pos-bar relative z-40 flex min-h-16 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2 text-ink min-[1440px]:gap-4 min-[1440px]:px-6">
      <div className="flex shrink-0 items-center gap-2 border-r border-line pr-3 xl:pr-5">
        <LogoMark dark size={36} />
        <span
          className={cn(
            "hidden text-[17px] font-bold",
            me.roleCode === "MANAGER" ? "min-[1440px]:inline" : "xl:inline",
          )}
        >
          PosCRM
        </span>
      </div>
      <nav
        ref={nav}
        className="flex min-w-[135px] flex-1 items-center gap-1"
        aria-label="Đơn đang mở"
      >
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
                "flex h-10 max-w-[144px] min-w-0 items-center gap-1 rounded-ctl px-2 text-sm font-medium xl:px-3",
                active ? "bg-brand-700 text-white" : "bg-soft text-ink-2 hover:bg-sunk",
              )}
            >
              {/* Thẻ hẹp: đơn app chỉ ghi mã đơn để không bị cắt mất mã */}
              <span className="truncate">
                {o.appOrderCode ?? orderLabel(o, floor)}
                {o.qrPending ? " · QR " + o.qrPending : ""}
              </span>
              {o.drafts > 0 ? (
                <span className="h-2 w-2 shrink-0 rounded-full bg-warn-500" title="Có món nháp" />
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
              "flex h-10 shrink-0 items-center gap-1 rounded-ctl px-2 text-sm font-medium whitespace-nowrap",
              listOpen ? "bg-brand-50 text-brand-800" : "text-ink-2 hover:bg-sunk",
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
          className="flex size-10 shrink-0 items-center justify-center rounded-ctl border border-dashed border-line-strong text-brand-700 hover:bg-brand-50"
        >
          <Plus size={17} />
        </button>
      </nav>
      {mode === "floor" && <QuickProductSearch key={order?.id} />}
      <div className="ml-auto flex items-center gap-1 min-[1440px]:gap-2">
        {(me.dutyManager ||
          (me.roleCode === "MANAGER" &&
            me.grants[P.PAYMENT] === "ALL" &&
            me.grants[P.ORDER] === "ALL")) && (
          <>
            <button
              type="button"
              aria-label="Thu ngân trực ca"
              aria-haspopup="dialog"
              title={me.dutyManager ? "Đổi người trực hoặc trở lại điều hành" : "Thu ngân trực ca"}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-ctl border border-line bg-white px-2.5 text-sm font-semibold text-ink-2 hover:bg-soft"
              onClick={() => showDuty(true)}
            >
              {me.dutyManager ? (
                <ArrowRightLeft size={16} className="text-brand-700" />
              ) : (
                <UserRoundCheck size={17} className="text-brand-700" />
              )}
              <span className={broken.length ? "hidden xl:inline" : "hidden lg:inline"}>
                Thu ngân trực ca
              </span>
            </button>
            {duty && <DutyDialog close={() => showDuty(false)} />}
          </>
        )}
        {canLeadShift(me.roleCode) && (
          <>
            <button
              type="button"
              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-ctl bg-brand-50 px-3 text-sm font-semibold text-brand-800 hover:bg-brand-100"
              title={waiting ? `Điều hành ca · ${waiting} máy chờ duyệt` : "Điều hành ca"}
              aria-label={waiting ? `Điều hành ca, ${waiting} máy chờ duyệt` : "Điều hành ca"}
              onClick={() => showTools(true)}
            >
              <ClipboardList size={17} />
              <span
                className={
                  recent.length > 1 || broken.length ? "hidden lg:inline" : "hidden md:inline"
                }
              >
                Điều hành ca
              </span>
              {waiting > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-danger-600 px-1 text-xs font-bold text-white">
                  {waiting}
                </span>
              )}
            </button>
            {tools && <ShiftTools close={() => showTools(false)} devicesFirst={waiting > 0} />}
          </>
        )}
        <ShiftChip />
        {broken.length || held ? (
          <button
            type="button"
            onClick={() => setDialog({ kind: "printers" })}
            className="flex h-9 max-w-64 items-center gap-1.5 rounded-full bg-warn-100 px-3 text-[13px] font-semibold text-warn-900"
          >
            <Printer size={15} className="shrink-0" />
            <span className="truncate">
              {held ? (
                `${held} phiếu chưa in`
              ) : (
                <>
                  <span className="hidden lg:inline">Máy in lỗi: </span>
                  {broken.map((p) => p.name).join(", ")}
                </>
              )}
            </span>
          </button>
        ) : null}
        <span
          className={cn(
            "hidden h-10 items-center gap-2 rounded-lg px-2 text-[13px] whitespace-nowrap lg:flex",
            status === "online" ? "pos-online text-subtle" : "bg-danger-50 text-danger-700",
          )}
          title="Kết nối tới máy chủ của quán"
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              status === "online" ? "bg-brand-600" : "bg-danger-600",
            )}
          />
          {status === "online" ? (
            <span className={me.roleCode === "MANAGER" ? "max-[1439px]:sr-only" : undefined}>
              Trực tuyến
            </span>
          ) : status === "connecting" ? (
            "Đang kết nối…"
          ) : (
            "Mất kết nối máy chủ"
          )}
        </span>
        <GuestInbox />
        <NoticeBell />
        <UserMenu
          name={me.name}
          roleName={me.dutyManager ? "Đang trực quầy" : me.roleName}
          canAdmin={isAdmin(me.roleCode) && ADMIN_PERMISSIONS.some((p) => me.grants[p])}
          canReport={!!me.grants[P.REPORT]}
        />
      </div>
    </header>
  );
}

/** Số máy chờ duyệt, chỉ hỏi khi chạy trên tên miền và người đang dùng là quản lý (8A.3). */
function useWaitingDevices() {
  const { setup, me } = usePos();
  const on = setup.deviceApproval && canLeadShift(me.roleCode);
  const { data } = useApi<DeviceList>(on ? "/api/devices" : null, DEVICE_EVENTS);
  useServerEvents(["device.request"], (e) => {
    if (!on || e.type !== "device.request") return;
    const d = e.data as { code: string; userName: string };
    toast.info(
      `${d.userName} xin duyệt máy ${d.code.slice(0, 3)} ${d.code.slice(3)}`,
      "Mở Điều hành ca, chọn Duyệt máy.",
    );
  });
  return data?.devices.filter((d) => d.waiting).length ?? 0;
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
  const { setDialog, shortcuts, setup, me } = usePos();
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
    <div
      className="relative"
      ref={ref}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          setOpen(false);
          ref.current?.querySelector("button")?.focus();
        }
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={me.dutyManager ? name + " · Thu ngân trực ca" : name}
        className="flex h-11 items-center gap-2 rounded-ctl px-2 hover:bg-sunk"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
          {initials(name)}
        </span>
        <span
          className={cn(
            "max-w-28 truncate text-left leading-tight",
            me.dutyManager ? "hidden sm:block" : "hidden lg:block",
          )}
        >
          <span className="block text-sm font-semibold">{name}</span>
          <span className="block text-xs text-subtle">{roleName}</span>
        </span>
        <ChevronDown size={15} className="text-subtle" />
      </button>
      {open ? (
        <div className="pos-popover top-12 right-0 w-[240px] overflow-y-auto p-1.5">
          <div className="mb-1 break-words border-b border-line px-3 py-2 text-sm font-semibold text-brand-800">
            {me.branchName}
          </div>
          {!isPosOnly(me.roleCode) && (
            <>
              <Link href="/phieu-luong" className={item}>
                <ReceiptText size={16} /> Phiếu lương của tôi
              </Link>
              {setup.qrAttendanceEnabled && (
                <Link href="/cham-ca" className={item}>
                  <QrCode size={16} /> Chấm công tại quầy
                </Link>
              )}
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
            </>
          )}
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
            <Keyboard size={16} /> Phím tắt{" "}
            <kbd className="ml-auto text-xs text-subtle">{shortcuts.help || "?"}</kbd>
          </button>
          <button type="button" className={item} onClick={() => void lockScreen()}>
            <Lock size={16} /> Khóa màn hình{" "}
            {shortcuts.lock && <kbd className="ml-auto text-xs text-subtle">{shortcuts.lock}</kbd>}
          </button>
          <button type="button" className={cn(item, "text-danger-700")} onClick={signOut}>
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
    <div ref={ref} className="pos-popover top-11 left-0 flex w-[440px] flex-col">
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <h2 className="text-[17px] font-bold">{floor.orders.length} đơn đang mở</h2>
        <button
          type="button"
          aria-label="Đóng"
          onClick={onClose}
          className="grid size-10 shrink-0 place-items-center rounded-ctl text-muted hover:bg-sunk"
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
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
      </div>
      <div className="thin-scroll mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map(([title, items]) =>
          items.length ? (
            <div key={title} className="mt-2">
              <div className="px-2 pb-1 text-xs font-semibold text-subtle">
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
