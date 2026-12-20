"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { MoneyInput } from "@/components/ui/money-input";
import { Field, Input, Select } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { toast } from "@/components/ui/toast";
import { formatDayKey, formatVnd as vnd } from "@/lib/format";
import { useNow } from "@/lib/client/clock";
import { cn } from "@/lib/cn";
import { Lookup, type Hit } from "./find-customer";
import { Grid, Num, Pick } from "./common";
import type { schedule } from "@/modules/crm/reservations";
type Data = Awaited<ReturnType<typeof schedule>>;
import { date, hour, local, plus, type Booking } from "./booking-time";
import { BookingDate } from "./booking-date";
import { BookingAgenda, BookingDetail } from "./booking-agenda";
const when = (s: string) => new Date(s + ":00+07:00").toISOString();
const pad = (n: number) => String(n).padStart(2, "0");
const label = (b: Booking) => b.customer.name + " · " + b.guests + " khách";
type Run = (body: Record<string, unknown>) => Promise<boolean>;
function Editor({
  data,
  day,
  at,
  old,
  atCounter,
  mode,
  save,
  close,
  canPay,
  busy,
}: {
  data: Data;
  day: string;
  at: number;
  old?: Booking;
  atCounter: boolean;
  mode: string;
  save: Run;
  close: () => void;
  canPay: boolean;
  busy: boolean;
}) {
  const [customer, set] = useState<Hit | null>(null),
    [tableId, table] = useState(old?.tableId ?? ""),
    [duration, dur] = useState(old?.duration ?? 90),
    [guests, size] = useState(2),
    [deposit, cash] = useState(0),
    [method, pay] = useState(old?.method ?? "CASH"),
    [note, comment] = useState(""),
    [start, time] = useState(old ? local(old.startAt) : day + "T" + pad(at) + ":00"),
    [items, add] = useState<{ productId: string; quantity: number }[]>([]);
  const title =
    mode === "book"
      ? atCounter
        ? "Tạo lịch hẹn"
        : "Tạo phiếu đặt"
      : mode === "move"
        ? "Đổi giờ, đổi bàn"
        : mode === "deposit"
          ? old?.deposit
            ? "Nhận thêm cọc"
            : "Nhận cọc"
          : "Hủy đặt bàn";
  const submit = async () => {
    if (mode === "cancel") return save({ action: mode, id: old?.id, keep: deposit, reason: note });
    if (mode === "deposit") return save({ action: mode, id: old?.id, method, amount: deposit });
    const slot = { startAt: when(start), duration, tableId: tableId || null };
    return save(
      mode === "book"
        ? { ...slot, action: mode, customerId: customer?.id, guests, deposit, method, note, items }
        : { ...slot, action: mode, id: old?.id },
    );
  };
  return (
    <Dialog
      open
      title={title}
      size={mode === "book" ? "lg" : "md"}
      dismissable={!busy}
      description={
        old
          ? label(old) + " · " + hour(old.startAt) + " ngày " + formatDayKey(date(old.startAt))
          : undefined
      }
      onClose={close}
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            Quay lại
          </Button>
          <Button
            loading={busy}
            variant={mode === "cancel" ? "danger-solid" : "primary"}
            disabled={
              !start ||
              (mode === "deposit" && !deposit) ||
              (mode === "book" && !customer) ||
              (mode === "cancel" && (!note.trim() || deposit > (old?.deposit ?? 0)))
            }
            onClick={() => void submit()}
          >
            {mode === "cancel"
              ? "Xác nhận hủy"
              : mode === "move"
                ? "Lưu thay đổi"
                : mode === "deposit"
                  ? "Lưu tiền cọc"
                  : title}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {mode === "book" && <Lookup value={customer} set={set} create />}
        {(mode === "book" || mode === "move") && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Giờ đến">
              <BookingDate label="Giờ đến" withTime value={start} onChange={time} />
            </Field>
            <Num label="Thời lượng (phút)" min={15} max={1440} value={duration} set={dur} />
            {mode === "book" && (
              <Num label="Số khách" min={1} max={500} value={guests} set={size} />
            )}
            <div className={mode === "move" ? "sm:col-span-2" : undefined}>
              <Pick
                label="Bàn"
                empty="Chờ xếp bàn"
                value={tableId}
                set={table}
                items={data.tables.map((t) => ({ ...t, name: t.name + " · " + t.seats + " chỗ" }))}
              />
            </div>
          </div>
        )}
        {(mode === "book" || mode === "deposit") && canPay && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={mode === "deposit" ? "Số tiền nhận (đ)" : "Đã nhận cọc (đ)"}>
              <MoneyInput placeholder="0" value={deposit || null} onChange={(v) => cash(v ?? 0)} />
            </Field>
            <Field label="Hình thức nhận">
              <Select
                disabled={!!old?.deposit}
                value={method}
                onChange={(e) => pay(e.target.value)}
              >
                <option value="CASH">Tiền mặt</option>
                <option value="BANK">Chuyển khoản</option>
              </Select>
            </Field>
          </div>
        )}
        {mode === "book" && (
          <>
            <Pick
              label="Món đặt trước"
              items={data.products.filter((p) => !items.some((i) => i.productId === p.id))}
              empty="Thêm món"
              value=""
              set={(v) => v && add([...items, { productId: v, quantity: 1 }])}
            />
            {items.map((i, k) => (
              <div className="flex items-center gap-3" key={i.productId}>
                <span className="flex-1">
                  {data.products.find((p) => p.id === i.productId)?.name}
                </span>
                <Input
                  className="w-20"
                  type="number"
                  min="1"
                  aria-label="Số phần"
                  value={i.quantity}
                  onChange={(e) =>
                    add(items.map((x, j) => (j === k ? { ...x, quantity: +e.target.value } : x)))
                  }
                />
                <Button onClick={() => add(items.filter((x) => x !== i))}>Bỏ</Button>
              </div>
            ))}
          </>
        )}
        {mode === "deposit" && old && (
          <p className="flex items-center justify-between gap-2 border-t border-line pt-3 text-sm text-subtle">
            Tổng cọc sau khi nhận{" "}
            <strong className="num text-base text-ink">{vnd(old.deposit + deposit)}</strong>
          </p>
        )}
        {mode === "cancel" && old && old.deposit > 0 && (
          <>
            <Field
              label="Giữ lại làm doanh thu (đ)"
              error={deposit > old.deposit ? "Vượt quá số tiền đã cọc" : undefined}
            >
              <MoneyInput placeholder="0" value={deposit || null} onChange={(v) => cash(v ?? 0)} />
            </Field>
            <p className="rounded-lg bg-gold-50 p-3 text-sm text-gold-900">
              Đã cọc {vnd(old.deposit)}. Hoàn khách {vnd(Math.max(0, old.deposit - deposit))}{" "}
              {old.method === "BANK"
                ? "bằng chuyển khoản, xác nhận sau khi đã chuyển."
                : "bằng tiền mặt."}
            </p>
          </>
        )}
        {(mode === "book" || mode === "cancel") && (
          <Field label={mode === "book" ? "Ghi chú" : "Lý do hủy"}>
            <Input value={note} onChange={(e) => comment(e.target.value)} />
          </Field>
        )}
      </div>
    </Dialog>
  );
}
export function Bookings({
  data,
  today,
  canPay,
  canOrder,
  pos,
}: {
  data: Data;
  today: string;
  canPay: boolean;
  canOrder: boolean;
  pos?: {
    close: () => void;
    initialDay: string;
    refresh: () => void;
    onSaved: (orderId: string | null) => void;
  };
}) {
  const [retry, setRetry] = useState("");
  const [day, setDay] = useState(pos?.initialDay ?? today),
    [tab, switchTab] = useState(pos ? 2 : 0),
    [selected, select] = useState(""),
    [inspecting, inspect] = useState(false),
    [mode, show] = useState(""),
    [at, setAt] = useState(17),
    [busy, setBusy] = useState(false);
  const router = useRouter(),
    now = useNow();
  const days = Array.from({ length: tab === 1 ? 7 : 1 }, (_, i) => plus(day, i));
  const rows = data.bookings.filter((b) => days.includes(date(b.startAt)));
  const queue = rows.filter((b) => !b.tableId);
  const b = rows.find((x) => x.id === selected) ?? rows[0];
  const hours = Array.from({ length: 6 }, (_, i) => at + i);
  const refresh = pos?.refresh ?? router.refresh;
  useEffect(() => {
    if (mode || busy) return;
    const id = setInterval(refresh, 30000);
    return () => clearInterval(id);
  }, [refresh, mode, busy]);
  const reminder = (x: Booking) => {
    if (!now) return "";
    const mins = (Date.parse(x.startAt) - now.getTime()) / 60000;
    return mins < 0 ? "Quá giờ" : mins <= 30 ? "Sắp đến" : "";
  };
  const save: Run = async (body) => {
    if (busy) return false;
    setBusy(true);
    try {
      const r = await apiFetch<{ id: string; orderId: string | null }>("/api/reservations", {
        body,
        idempotencyKey: newKey("res"),
      });
      pos?.onSaved(r.orderId);
      if (r.orderId) {
        if (!pos) router.push("/thu-ngan?don=" + r.orderId);
        return true;
      }
      if (typeof body.startAt === "string") {
        setDay(date(body.startAt));
        setAt(Math.min(18, Math.max(0, Number(hour(body.startAt).slice(0, 2)) - 1)));
      }
      select(r.id);
      inspect(body.action !== "cancel");
      show("");
      if (!pos) router.refresh();
      toast.success("Đã cập nhật lịch đặt bàn");
      return true;
    } catch (e) {
      if (body.action === "arrive") setRetry(String(body.id));
      toast.error("Chưa cập nhật được", errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  function drop(e: React.DragEvent, tableId: string, d: string, h?: number) {
    e.preventDefault();
    const x = data.bookings.find((r) => r.id === e.dataTransfer.getData("text/plain"));
    if (!x) return;
    const hh =
      h === undefined
        ? hour(x.startAt)
        : pad(h) +
          ":" +
          pad(
            Math.min(
              3,
              Math.max(
                0,
                Math.floor(
                  (4 * (e.clientX - e.currentTarget.getBoundingClientRect().left)) /
                    e.currentTarget.clientWidth,
                ),
              ),
            ) * 15,
          );
    void save({
      action: "move",
      id: x.id,
      tableId,
      startAt: when(d + "T" + hh),
      duration: x.duration,
    });
  }
  const choose = (x: Booking) => {
    select(x.id);
    inspect(true);
    setAt(Math.min(18, Math.max(0, Number(hour(x.startAt).slice(0, 2)) - 1)));
  };
  const drag = (x: Booking) => ({
    draggable: true,
    onClick: () => choose(x),
    onDragStart: (e: React.DragEvent) => e.dataTransfer.setData("text/plain", x.id),
  });
  const detail = b && (
    <BookingDetail
      booking={b}
      canPay={canPay}
      canOrder={canOrder}
      busy={busy}
      retry={retry === b.id}
      edit={show}
      arrive={(chooseAgain) => void save({ action: "arrive", id: b.id, chooseAgain })}
    />
  );
  return (
    <>
      {pos ? (
        <BookingAgenda
          day={day}
          today={today}
          change={(next) => {
            setDay(next);
            select("");
            inspect(false);
          }}
          rows={rows}
          current={b}
          selected={inspecting ? selected : ""}
          onBack={() => inspect(false)}
          choose={choose}
          reminder={reminder}
          create={() => show("book")}
          close={pos.close}
          detail={detail}
        />
      ) : (
        <div className="grid min-w-0 gap-4">
          <PageHeader
            crumbs={["Khách hàng", "Đặt bàn"]}
            title="Đặt bàn"
            description={
              day.split("-").reverse().join("/") +
              " · " +
              rows.length +
              " lượt đặt · " +
              queue.length +
              " phiếu chờ xếp bàn"
            }
            actions={
              <>
                <div className="flex rounded-xl bg-sunk-2 p-1">
                  {["Ngày", "Tuần", "Danh sách"].map((t, i) => (
                    <Button
                      size="sm"
                      key={i}
                      variant={tab === i ? "outline" : "ghost"}
                      onClick={() => switchTab(i)}
                    >
                      {t}
                    </Button>
                  ))}
                </div>
                <Button variant="primary" onClick={() => show("book")}>
                  + Phiếu đặt
                </Button>
              </>
            }
          />
          <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(368px,1fr)]">
            <Card className="min-w-0 p-5">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-[17px] font-bold">Lịch theo bàn</h2>
                <Button
                  onClick={() => {
                    setDay(today);
                    select("");
                  }}
                >
                  Hôm nay
                </Button>
                <div className="w-40">
                  <BookingDate
                    label="Ngày xem lịch"
                    value={day}
                    onChange={(next) => {
                      setDay(next || today);
                      select("");
                    }}
                  />
                </div>
                {!tab && (
                  <Select
                    className="w-32"
                    value={at}
                    aria-label="Giờ bắt đầu"
                    onChange={(e) => setAt(+e.target.value)}
                  >
                    {Array.from({ length: 19 }, (_, i) => (
                      <option key={i} value={i}>
                        {pad(i)}:00
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              {tab === 2 ? (
                <>
                  <Grid
                    numeric={[2, 4]}
                    labels={["Giờ", "Khách", "Số khách", "Bàn", "Cọc", "Nhắc"]}
                  >
                    {rows.map((x) => (
                      <tr key={x.id}>
                        <td>{hour(x.startAt)}</td>
                        <td>
                          <button
                            className="font-semibold text-brand-800"
                            onClick={() => choose(x)}
                          >
                            {x.customer.name}
                          </button>
                        </td>
                        <td>{x.guests}</td>
                        <td>{x.table || "Chờ xếp"}</td>
                        <td>{vnd(x.deposit)}</td>
                        <td>{reminder(x)}</td>
                      </tr>
                    ))}
                  </Grid>
                  {!rows.length && <Empty title="Chưa có lượt đặt trong ngày" />}
                </>
              ) : (
                <div className="overflow-auto">
                  <div className="min-w-[640px] text-[13px]">
                    <div className="flex border-b border-line py-2 text-muted">
                      <b className="w-24">Bàn</b>
                      {(tab
                        ? days.map((d) => d.slice(5).split("-").reverse().join("/"))
                        : hours.map((h) => pad(h) + ":00")
                      ).map((s) => (
                        <span key={s} className="flex-1 pl-1">
                          {s}
                        </span>
                      ))}
                    </div>
                    {data.tables.map((t) => (
                      <div key={t.id} className="flex min-h-12 border-b border-line-soft">
                        <b className="my-auto w-24 truncate pr-1">{t.name}</b>
                        {tab ? (
                          days.map((d) => (
                            <div
                              key={d}
                              className="min-w-0 flex-1 border-l border-line-soft p-1 hover:bg-brand-50"
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => drop(e, t.id, d)}
                            >
                              {rows
                                .filter((x) => x.tableId === t.id && date(x.startAt) === d)
                                .map((x) => (
                                  <button
                                    {...drag(x)}
                                    key={x.id}
                                    className="mb-0.5 block w-full truncate rounded-md bg-brand-100 p-1 text-left"
                                  >
                                    {hour(x.startAt)} {x.customer.name}
                                  </button>
                                ))}
                            </div>
                          ))
                        ) : (
                          <div className="relative flex flex-1">
                            {hours.map((h) => (
                              <div
                                key={h}
                                className="flex-1 border-l border-line-soft hover:bg-brand-50"
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => drop(e, t.id, day, h)}
                              />
                            ))}
                            {data.bookings
                              .filter((x) => x.tableId === t.id)
                              .map((x) => {
                                const start =
                                  (Date.parse(x.startAt) -
                                    Date.parse(when(day + "T" + pad(at) + ":00"))) /
                                  60000;
                                const left = Math.max(0, start),
                                  right = Math.min(360, start + x.duration);
                                if (left >= right) return null;
                                return (
                                  <button
                                    key={x.id}
                                    {...drag(x)}
                                    title={
                                      hour(x.startAt) +
                                      " – " +
                                      hour(x.endAt) +
                                      " · " +
                                      label(x) +
                                      (x.deposit ? " · Cọc " + vnd(x.deposit) : "")
                                    }
                                    className={cn(
                                      "absolute inset-y-1 cursor-grab overflow-hidden rounded-r-lg border-l-4 px-2 text-left text-xs! leading-tight font-semibold",
                                      b?.id === x.id
                                        ? "border-info-700 bg-info-50 text-info-700"
                                        : x.deposit
                                          ? "border-gold-600 bg-gold-50 text-gold-900"
                                          : "border-brand-700 bg-brand-100 text-brand-800",
                                    )}
                                    style={{
                                      left: left / 3.6 + "%",
                                      width: (right - left) / 3.6 + "%",
                                    }}
                                  >
                                    <span className="block truncate">{label(x)}</span>
                                    {x.deposit > 0 && (
                                      <span className="mt-0.5 block truncate text-[11px] font-medium">
                                        Cọc {vnd(x.deposit)}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="mt-4 text-[13px] text-muted">
                Kéo phiếu vào lịch để xếp bàn hoặc đổi giờ. Chọn Danh sách để xem tất cả các giờ
                trong ngày.
              </p>
              {rows
                .filter((x) => reminder(x))
                .map((x) => (
                  <button
                    key={x.id}
                    className="mt-2 block text-sm font-semibold text-gold-900"
                    onClick={() => choose(x)}
                  >
                    {reminder(x)} · {hour(x.startAt)} · {label(x)}
                  </button>
                ))}
            </Card>
            <div className="grid gap-4">
              <Card>
                <CardHeader title="Chờ xếp bàn" />
                <div className="grid gap-2 p-4">
                  {queue.map((x) => (
                    <button
                      key={x.id}
                      {...drag(x)}
                      className="cursor-grab rounded-xl border border-dashed border-line-strong p-3 text-left text-sm hover:bg-soft"
                    >
                      <b>{label(x)}</b>
                      <p className="mt-1 text-xs text-muted">
                        {hour(x.startAt)} · {x.duration} phút · {x.note || "Chưa có ghi chú"}
                      </p>
                    </button>
                  ))}
                  {!queue.length && <p className="text-sm text-muted">Không có phiếu chờ</p>}
                </div>
              </Card>
              {detail && <Card>{detail}</Card>}
            </div>
          </div>
        </div>
      )}
      {mode && (
        <Editor
          atCounter={!!pos}
          old={mode === "book" ? undefined : b}
          data={data}
          mode={mode}
          day={day}
          at={at}
          canPay={canPay}
          save={save}
          busy={busy}
          close={() => show("")}
        />
      )}
      <style>{`@media print {
        body:has(#booking-slip) *:not(:has(#booking-slip)):not(#booking-slip):not(#booking-slip *) {
          display: none !important;
        }
        body:has(#booking-slip), body *:has(#booking-slip) {
          display: block !important;
          height: auto !important;
          min-height: 0 !important;
          overflow: visible !important;
          padding: 0 !important;
          margin: 0 !important;
          border: none !important;
          background: white !important;
        }
        #booking-slip { padding: 5mm; color: black; }
      }`}</style>
    </>
  );
}
