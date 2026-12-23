import type { ReactNode } from "react";
import {
  CalendarDays,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleX,
  Clock3,
  HandCoins,
  NotebookPen,
  Plus,
  Printer,
  UsersRound,
  Utensils,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { BookingDate } from "./booking-date";
import { DialogSplit } from "@/components/ui/dialog-split";
import { cn } from "@/lib/cn";
import { formatDayKey, formatVnd as vnd } from "@/lib/format";
import { date, hour, plus, type Booking } from "./booking-time";

function DayPicker({
  day,
  today,
  change,
}: {
  day: string;
  today: string;
  change: (d: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 p-3 sm:px-5">
      <div className="flex h-11 min-w-0 flex-1 items-center rounded-ctl border border-line-2">
        <Button
          variant="ghost"
          className="size-11 shrink-0 px-0"
          aria-label="Ngày trước"
          onClick={() => change(plus(day, -1))}
        >
          <ChevronLeft size={18} />
        </Button>
        <BookingDate
          compact
          label="Ngày xem lịch"
          value={day}
          onChange={(next) => change(next || today)}
        />
        <Button
          variant="ghost"
          className="size-11 shrink-0 px-0"
          aria-label="Ngày sau"
          onClick={() => change(plus(day, 1))}
        >
          <ChevronRight size={18} />
        </Button>
      </div>
      <Button className="h-11 shrink-0 px-3" onClick={() => change(today)}>
        Hôm nay
      </Button>
    </div>
  );
}

export function BookingAgenda({
  day,
  today,
  change,
  rows,
  current,
  selected,
  onBack,
  choose,
  reminder,
  create,
  close,
  detail,
}: {
  day: string;
  today: string;
  change: (d: string) => void;
  rows: Booking[];
  current?: Booking;
  selected: string;
  onBack: () => void;
  choose: (x: Booking) => void;
  reminder: (x: Booking) => string;
  create: () => void;
  close: () => void;
  detail: ReactNode;
}) {
  const activeId = current?.id === selected ? selected : undefined;
  const picker = <DayPicker day={day} today={today} change={change} />;
  return (
    <Dialog
      open
      title="Lịch hẹn"
      size="xl"
      onClose={close}
      flush
      description={
        <span aria-live="polite">
          {activeId && <span className="md:hidden">{formatDayKey(day)}</span>}
          <span className={activeId ? "max-md:hidden" : undefined}>
            {rows.length} lịch hẹn · {rows.reduce((n, x) => n + x.guests, 0)} khách
          </span>
        </span>
      }
      actions={
        <Button
          variant={current ? "outline" : "primary"}
          aria-label="+ Tạo lịch hẹn"
          className="h-11 gap-1.5 px-3 max-[360px]:px-2"
          onClick={create}
        >
          <Plus aria-hidden size={17} />
          <span>
            Tạo<span className="max-[360px]:hidden"> lịch hẹn</span>
          </span>
        </Button>
      }
    >
      {current ? (
        <DialogSplit
          listKey={day}
          selection={activeId}
          onBack={onBack}
          backLabel="Danh sách lịch hẹn"
          toolbar={
            <>
              {picker}
              <div
                aria-hidden
                className="grid grid-cols-[44px_1fr_auto] gap-2 bg-soft px-4 py-2 text-xs font-medium text-subtle sm:grid-cols-[52px_1fr_auto] sm:px-5"
              >
                <span>Giờ</span>
                <span>Khách đặt</span>
                <span>Tiền cọc</span>
              </div>
            </>
          }
          list={rows.map((x) => {
            const active = x.id === current.id;
            const status = reminder(x);
            return (
              <button
                key={x.id}
                type="button"
                aria-pressed={active}
                className={cn(
                  "grid min-h-16 w-full grid-cols-[44px_minmax(0,1fr)_auto] content-center items-baseline gap-2 border-b border-line-soft px-4 py-2 text-left text-sm last:border-0 focus-visible:-outline-offset-2 sm:grid-cols-[52px_minmax(0,1fr)_auto] sm:px-5",
                  active
                    ? "bg-brand-50 shadow-[inset_3px_0_var(--color-brand-700)]"
                    : "hover:bg-soft",
                )}
                onClick={() => choose(x)}
              >
                <time
                  dateTime={x.startAt}
                  className={cn("font-semibold", active && "text-brand-800")}
                >
                  {hour(x.startAt)}
                </time>
                <span className="grid min-w-0 gap-1">
                  <span className="truncate font-semibold" title={x.customer.name}>
                    {x.customer.name}
                  </span>
                  <span className="truncate text-xs leading-4 text-subtle">
                    {x.table || "Chờ xếp bàn"} · {x.guests} khách
                  </span>
                </span>
                <span className="num grid gap-1 text-right text-xs leading-4">
                  <span
                    className={x.deposit ? "text-[13px] font-semibold text-ink-2" : "text-subtle"}
                  >
                    {x.deposit ? vnd(x.deposit) : "Chưa cọc"}
                  </span>
                  {status && <span className="font-medium text-gold-900">{status}</span>}
                </span>
              </button>
            );
          })}
          detail={detail}
        />
      ) : (
        <div className="min-h-72">
          <div className="mx-auto max-w-md">{picker}</div>
          <div className="grid justify-items-center gap-3 border-t border-line-soft px-4 py-12 text-center">
            <CalendarDays aria-hidden size={32} className="text-subtle" />
            <p className="font-semibold">Chưa có lịch hẹn trong ngày</p>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function BookingDetail({
  booking: b,
  canOrder,
  canPay,
  atCounter,
  busy,
  retry,
  arrive,
  edit,
}: {
  booking: Booking;
  /** Nhận bàn là mở đơn ở quầy, nên trang Quản lý chỉ xếp lịch chứ không nhận khách. */
  atCounter: boolean;
  canOrder: boolean;
  canPay: boolean;
  busy: boolean;
  retry: boolean;
  arrive: (chooseAgain?: boolean) => void;
  edit: (mode: "move" | "deposit" | "cancel") => void;
}) {
  const chooseAgain = retry && b.items.length > 0;
  return (
    <div className="flex min-h-full flex-col text-sm">
      <div id="booking-slip" className="p-4 sm:p-5">
        <header className="mb-4 hidden border-b border-black pb-3 print:block">
          <h2 className="text-xl font-bold">Phiếu đặt bàn</h2>
          <p className="mt-1">
            Mã phiếu {b.id.slice(-8)} · {formatDayKey(date(b.startAt))}
          </p>
        </header>
        <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
          <div className="min-w-0">
            <h3 className="text-lg leading-6 font-semibold">{b.customer.name}</h3>
            <p className="num mt-1 text-subtle print:text-black">{b.customer.phone}</p>
          </div>
          <span
            className={cn(
              "table-ticket shrink-0 max-w-[44%]! print:bg-transparent print:text-black",
              b.table ? "bg-brand-700 text-white" : "bg-gold-50 text-gold-900",
            )}
          >
            {b.table || "Chờ xếp bàn"}
          </span>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-4 wrap-anywhere [&_dt]:flex [&_dt]:items-center [&_dt]:gap-2 [&_dt]:text-subtle [&_dd]:font-medium [&_svg]:hidden min-[380px]:[&_svg]:block print:[&_dt]:text-black print:[&_svg]:hidden">
          <dt>
            <Clock3 aria-hidden size={16} />
            Giờ đến
          </dt>
          <dd className="num">
            {hour(b.startAt)} – {hour(b.endAt)}
            {date(b.startAt) !== date(b.endAt) && " · qua đêm"}
          </dd>
          <dt>
            <UsersRound aria-hidden size={16} />
            Số khách
          </dt>
          <dd>{b.guests} khách</dd>
          <dt>
            <Wallet aria-hidden size={16} />
            Tiền cọc
          </dt>
          <dd className="num">
            {b.deposit ? (
              <>
                <strong>{vnd(b.deposit)}</strong>
                {b.method && (
                  <span className="font-normal text-subtle print:text-black">
                    {" "}
                    · {b.method === "BANK" ? "Chuyển khoản" : "Tiền mặt"}
                  </span>
                )}
              </>
            ) : (
              "Chưa cọc"
            )}
          </dd>
          {b.items.length > 0 && (
            <>
              <dt>
                <Utensils aria-hidden size={16} />
                Món đặt
              </dt>
              <dd className="grid gap-2">
                {b.items.map((i, k) => (
                  <p key={k}>
                    {i.quantity} × {i.name}
                  </p>
                ))}
              </dd>
            </>
          )}
          {b.note && (
            <>
              <dt>
                <NotebookPen aria-hidden size={16} />
                Ghi chú
              </dt>
              <dd className="whitespace-pre-line">{b.note}</dd>
            </>
          )}
        </dl>
      </div>
      <div className="mt-auto grid gap-3 px-4 pb-4 sm:px-5 sm:pb-5">
        {canOrder && (chooseAgain || !b.tableId || b.items.length > 0 || b.deposit > 0) && (
          <p
            className={cn(
              "text-[13px] leading-5",
              chooseAgain || !b.tableId ? "text-gold-900" : "text-subtle",
            )}
          >
            {chooseAgain ? (
              "Nếu món hết hoặc cần chọn cỡ, hãy chọn lại tại quầy. Món cũ được lưu vào ghi chú và tiền cọc được giữ nguyên."
            ) : !b.tableId ? (
              "Chọn “Đổi giờ, đổi bàn” để xếp bàn trước khi đón khách."
            ) : (
              <>
                {b.items.length > 0 && "Kiểm tra món đặt trước khi nhận bàn. "}
                {b.deposit > 0 && "Tiền cọc tự động trừ khi thanh toán."}
              </>
            )}
          </p>
        )}
        <div
          className={cn(
            "grid grid-cols-2 gap-2 border-t border-line pt-4 [&_button]:h-auto [&_button]:gap-1.5 [&_button]:px-2 [&_button]:whitespace-normal max-[380px]:[&_button]:text-[13px] max-[380px]:[&_svg]:hidden",
            // Quầy bấm bằng tay nên nút cao hơn; trang Quản lý dùng chuột, cao bằng mọi nút khác
            atCounter
              ? "[&_button]:min-h-11 [&_button]:py-2"
              : "[&_button]:min-h-10 [&_button]:py-1.5",
          )}
        >
          <Button onClick={() => window.print()}>
            <Printer aria-hidden size={16} />
            In phiếu đặt
          </Button>
          <Button disabled={busy} onClick={() => edit("move")}>
            <CalendarClock aria-hidden size={16} />
            Đổi giờ, đổi bàn
          </Button>
          {canPay && (
            <>
              <Button disabled={busy} onClick={() => edit("deposit")}>
                <HandCoins aria-hidden size={16} />
                Nhận cọc
              </Button>
              <Button disabled={busy} variant="danger" onClick={() => edit("cancel")}>
                <CircleX aria-hidden size={16} />
                Hủy đặt
              </Button>
            </>
          )}
          {!atCounter && (
            <p className="col-span-full text-[13px] text-subtle">
              Khách tới thì thu ngân mở Lịch hẹn ở màn thu ngân rồi bấm Nhận bàn.
            </p>
          )}
          {atCounter && canOrder && (
            <>
              {chooseAgain && (
                <Button
                  className="col-span-full"
                  disabled={!b.tableId || busy}
                  onClick={() => arrive(true)}
                >
                  Nhận bàn và chọn lại món tại quầy
                </Button>
              )}
              <Button
                className="col-span-full"
                variant="primary"
                disabled={!b.tableId || busy}
                onClick={() => arrive()}
              >
                Nhận bàn
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
