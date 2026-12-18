"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { toast } from "@/components/ui/toast";
import { formatVnd as vnd } from "@/lib/format";
import { useNow } from "@/lib/client/clock";
import { cn } from "@/lib/cn";
import { Lookup, type Hit } from "./find-customer";
import { Grid, Num, Pick } from "./common";
import type { schedule } from "@/modules/crm/reservations";
type Data = Awaited<ReturnType<typeof schedule>>;
type Booking = Data["bookings"][number];
const local = (s: string) => new Date(Date.parse(s) + 7 * 36e5).toISOString().slice(0, 16);
const date = (s: string) => local(s).slice(0, 10);
const hour = (s: string) => local(s).slice(11);
const when = (s: string) => new Date(s + ":00+07:00").toISOString();
const plus = (d: string, n: number) =>
  new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
const label = (b: Booking) => b.customer.name + " · " + b.guests + " khách";
type Run = (body: Record<string, unknown>) => Promise<boolean>;
function Editor({
  data,
  day,
  at,
  old,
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
    [method, pay] = useState("CASH"),
    [note, comment] = useState(""),
    [start, time] = useState(old ? local(old.startAt) : day + "T" + pad(at) + ":00"),
    [items, add] = useState<{ productId: string; quantity: number }[]>([]);
  const title =
    mode === "book"
      ? "Tạo phiếu đặt"
      : mode === "move"
        ? "Đổi giờ, đổi bàn"
        : mode === "deposit"
          ? "Nhận thêm cọc"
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
      size="lg"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Quay lại</Button>
          <Button
            loading={busy}
            variant={mode === "cancel" ? "danger-solid" : "primary"}
            disabled={
              !start ||
              (mode === "book" && !customer) ||
              (mode === "cancel" && (!note.trim() || deposit > (old?.deposit ?? 0)))
            }
            onClick={() => void submit()}
          >
            {mode === "cancel" ? "Xác nhận hủy" : mode === "move" ? "Lưu thay đổi" : title}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {mode === "book" ? (
          <Lookup value={customer} set={set} create />
        ) : (
          <b>{old && label(old)}</b>
        )}
        {(mode === "book" || mode === "move") && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Giờ đến">
              <Input type="datetime-local" value={start} onChange={(e) => time(e.target.value)} />
            </Field>
            <Num label="Thời lượng (phút)" min={15} max={1440} value={duration} set={dur} />
            {mode === "book" && (
              <Num label="Số khách" min={1} max={500} value={guests} set={size} />
            )}
            <Pick
              label="Bàn"
              empty="Chờ xếp bàn"
              value={tableId}
              set={table}
              items={data.tables.map((t) => ({ ...t, name: t.name + " · " + t.seats + " chỗ" }))}
            />
          </div>
        )}
        {(mode === "book" || mode === "deposit") && canPay && (
          <div className="grid grid-cols-2 gap-3">
            <Num label="Đã nhận cọc (đ)" value={deposit} set={cash} />
            <Field label="Hình thức nhận">
              <Select value={method} onChange={(e) => pay(e.target.value)}>
                <option value="CASH">Tiền mặt</option>
                <option value="BANK">Chuyển khoản đã nhận</option>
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
        {mode === "cancel" && old && (
          <>
            <Num label="Giữ lại làm doanh thu (đ)" max={old.deposit} value={deposit} set={cash} />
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
}: {
  data: Data;
  today: string;
  canPay: boolean;
  canOrder: boolean;
}) {
  const [retry, setRetry] = useState("");
  const [day, setDay] = useState(today),
    [tab, switchTab] = useState(0),
    [selected, select] = useState(""),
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
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 30000);
    return () => clearInterval(id);
  }, [router]);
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
      if (r.orderId) {
        router.push("/thu-ngan?don=" + r.orderId);
        return true;
      }
      if (typeof body.startAt === "string") {
        setDay(date(body.startAt));
        setAt(Math.min(18, Math.max(0, Number(hour(body.startAt).slice(0, 2)) - 1)));
      }
      select(r.id);
      show("");
      router.refresh();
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
    setAt(Math.min(18, Math.max(0, Number(hour(x.startAt).slice(0, 2)) - 1)));
  };
  const drag = (x: Booking) => ({
    draggable: true,
    onClick: () => choose(x),
    onDragStart: (e: React.DragEvent) => e.dataTransfer.setData("text/plain", x.id),
  });
  return (
    <div className="grid min-w-0 gap-[18px]">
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
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2.6fr)_minmax(285px,1fr)]">
        <Card className="min-w-0 p-5">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-[17px] font-bold">Lịch theo bàn</h2>
            <Button
              size="sm"
              onClick={() => {
                setDay(today);
                select("");
              }}
            >
              Hôm nay
            </Button>
            <Input
              aria-label="Ngày xem lịch"
              type="date"
              className="w-40"
              value={day}
              onChange={(e) => {
                setDay(e.target.value || today);
                select("");
              }}
            />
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
              <Grid labels={["Giờ", "Khách", "Số khách", "Bàn", "Cọc", "Nhắc"]}>
                {rows.map((x) => (
                  <tr key={x.id}>
                    <td>{hour(x.startAt)}</td>
                    <td>
                      <button className="font-semibold text-brand-800" onClick={() => choose(x)}>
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
            Kéo phiếu vào lịch để xếp bàn hoặc đổi giờ. Chọn Danh sách để xem tất cả các giờ trong
            ngày.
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
          {b && (
            <Card className="grid gap-3 p-5 text-sm">
              <h2 className="text-[17px] font-bold">
                {b.customer.name} · {hour(b.startAt)}
              </h2>
              <div id="booking-slip">
                <header className="mb-4 hidden border-b border-black pb-3 print:block">
                  <h2 className="text-xl font-bold">Phiếu đặt bàn</h2>
                  <p className="mt-1">
                    Mã phiếu {b.id.slice(-8)} · {date(b.startAt).split("-").reverse().join("/")}
                  </p>
                </header>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 wrap-anywhere [&_dt]:text-subtle print:[&_dt]:text-black [&_dd]:font-medium">
                  <dt>Khách</dt>
                  <dd>
                    {b.customer.name} · {b.customer.phone}
                  </dd>
                  <dt>Giờ đến</dt>
                  <dd>
                    {hour(b.startAt)} – {hour(b.endAt)} · {b.guests} khách
                    {date(b.startAt) !== date(b.endAt) && " · qua đêm"}
                  </dd>
                  <dt>Vị trí</dt>
                  <dd>{b.table || "Chờ xếp bàn"}</dd>
                  <dt>Tiền cọc</dt>
                  <dd>
                    {b.deposit ? vnd(b.deposit) : "Chưa cọc"}
                    {b.method === "BANK"
                      ? " · chuyển khoản"
                      : b.method === "CASH"
                        ? " · tiền mặt"
                        : ""}
                  </dd>
                  {b.items.length > 0 && (
                    <>
                      <dt>Món đặt</dt>
                      <dd>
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
                      <dt>Ghi chú</dt>
                      <dd>{b.note}</dd>
                    </>
                  )}
                </dl>
              </div>
              <div className="flex flex-wrap gap-2">
                {canOrder && (
                  <Button
                    variant="primary"
                    disabled={!b.tableId || busy}
                    onClick={() => save({ action: "arrive", id: b.id })}
                  >
                    Nhận bàn
                  </Button>
                )}
                {canOrder && retry === b.id && !!b.items.length && (
                  <Button
                    disabled={!b.tableId || busy}
                    onClick={() => save({ action: "arrive", id: b.id, chooseAgain: true })}
                  >
                    Nhận bàn và chọn lại món tại quầy
                  </Button>
                )}
                <Button onClick={() => window.print()}>In phiếu đặt</Button>
                <Button onClick={() => show("move")}>Đổi giờ, đổi bàn</Button>
                {canPay && (
                  <>
                    <Button onClick={() => show("deposit")}>Nhận cọc</Button>
                    <Button variant="danger" onClick={() => show("cancel")}>
                      Hủy đặt
                    </Button>
                  </>
                )}
              </div>
              <p className="rounded-xl bg-gold-50 p-3 text-[13px] text-gold-900">
                {retry === b.id && b.items.length
                  ? "Nếu món hết hoặc cần chọn cỡ, chọn lại tại quầy để chuyển danh sách món vào ghi chú. Tiền cọc được giữ nguyên."
                  : "Khi nhận bàn, kiểm tra món đặt trước rồi gửi bếp. Trừ tiền cọc ở màn thanh toán."}
              </p>
            </Card>
          )}
        </div>
      </div>
      {mode && (
        <Editor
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
    </div>
  );
}
