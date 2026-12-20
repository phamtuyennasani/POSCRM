"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, Link2, Minus, Plus, ReceiptText, Users, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/field";
import { Pills, Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { MAX_ORDER_TABLES } from "@/modules/orders/seating";
import { formatMoney, formatQty, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useOrderTitle, usePos } from "./pos-app";
import { lineStatus } from "./order-panel";
import { FreeTablePicker, useTableGroup } from "./free-table-picker";
import { orderLabel, type Floor, type FloorOrder, type OrderLine, type OrderView } from "./types";

// Thao tác bàn trên màn thu ngân (1B.1.10, KE-HOACH 5.7): chuyển bàn, ghép bàn, tách bàn,
// tách hóa đơn. Quy tắc nằm ở máy chủ (src/modules/orders/table-ops.ts); màn hình chỉ chọn và xem trước.

export type TableOpsTab = "move" | "merge" | "split";

const qtyText = (n: number) => formatQty(Math.round(n * 1000));

/** `pay`: mở từ màn thanh toán, "thanh toán trước một số món" (1B.1.6): tách hóa đơn rồi thu luôn. */
export function TableOpsDialog({
  tab,
  pay = false,
  onClose,
}: {
  tab: TableOpsTab;
  pay?: boolean;
  onClose: () => void;
}) {
  const { order } = usePos();
  const title = useOrderTitle();
  const [current, setCurrent] = useState<TableOpsTab>(tab);
  if (!order) return null;
  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={pay ? "Thanh toán trước một số món" : "Thao tác bàn"}
      description={`${title} · ${order.code} · ${formatMoney(order.totals.total)}đ`}
    >
      {pay ? null : (
        <Tabs
          value={current}
          onChange={setCurrent}
          className="-mt-1 mb-4 max-sm:grid max-sm:grid-cols-[1fr_1fr_1.5fr] max-sm:[&>button]:justify-center max-sm:[&>button]:px-1 max-sm:[&>button]:text-sm max-sm:[&>button]:whitespace-normal"
          items={[
            { value: "move", label: "Chuyển bàn" },
            { value: "merge", label: "Ghép bàn" },
            { value: "split", label: "Tách bàn · tách hóa đơn" },
          ]}
        />
      )}
      {pay ? (
        <SplitTab order={order} pay onClose={onClose} />
      ) : current === "move" ? (
        <MoveTab
          key={`${order.id}:${order.tables.map((t) => t.id).join(",")}`}
          order={order}
          onClose={onClose}
        />
      ) : current === "merge" ? (
        <MergeTab order={order} onClose={onClose} />
      ) : (
        <SplitTab order={order} onClose={onClose} />
      )}
    </Dialog>
  );
}

// ───────────────────────────── Dùng chung ─────────────────────────────

/** Thanh nút dính ở đáy hộp thoại. */
function Actions({
  children,
  note,
  summary,
}: {
  children: ReactNode;
  note?: ReactNode;
  summary?: ReactNode;
}) {
  return (
    <div className="dialog-foot sticky bottom-[calc(-1*var(--panel-space))] z-10 -mx-(--panel-gutter) -mb-(--panel-space) mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-soft">
      {summary}
      {note ? <div className="mr-auto">{note}</div> : null}
      {children}
    </div>
  );
}

function Blocked({ text }: { text: string }) {
  return (
    <div className="flex gap-2.5 rounded-[14px] border border-danger-100 bg-danger-50 px-4 py-3 text-sm text-danger-700">
      <AlertTriangle size={17} className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </div>
  );
}

function StepTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-2 text-sm font-bold">
      {children}
      {hint ? <span className="font-normal text-subtle"> · {hint}</span> : null}
    </div>
  );
}

function NoticeBox({
  checked,
  onChange,
  text,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  text: string;
}) {
  return <Checkbox checked={checked} onChange={onChange} label={text} />;
}

/** Tình trạng một bàn khi chọn làm bàn đích. */
type TableState = "free" | "self" | "busy" | "joined";

function tableInfo(floor: Floor, orders: Map<string, FloorOrder>, tableId: string, selfId: string) {
  const t = floor.tables.find((x) => x.id === tableId)!;
  if (t.orderIds.includes(selfId) && t.orderIds.length === 1)
    return { state: "self" as TableState, sub: "Bàn hiện tại", others: [] as FloorOrder[] };
  const others = t.orderIds
    .filter((id) => id !== selfId)
    .map((id) => orders.get(id))
    .filter((o): o is FloorOrder => !!o);
  if (others.length === 0) return { state: "free" as TableState, sub: "Trống", others };
  // Bàn phụ của một đơn ngồi nhiều bàn: "đã gộp vào" bàn chính của đơn đó
  const main =
    others.length === 1 && others[0].tableIds[0] !== tableId ? others[0].tableIds[0] : null;
  if (main) {
    const name = floor.tables.find((x) => x.id === main)?.name ?? "";
    return { state: "joined" as TableState, sub: `Đã gộp vào ${name}`, others };
  }
  const total = others.reduce((s, o) => s + o.total, 0);
  return {
    state: "busy" as TableState,
    sub:
      others.length > 1
        ? `${others.length} hóa đơn · ${formatMoney(total)}`
        : `Có khách · ${formatMoney(total)}`,
    others,
  };
}

function TableGrid({
  selfId,
  value,
  onPick,
  disable,
  subOf,
}: {
  selfId: string;
  value: string | string[] | null;
  onPick: (id: string, state: TableState) => void;
  disable?: (state: TableState) => boolean;
  subOf?: (state: TableState, sub: string) => string;
}) {
  const { floor } = usePos();
  const [area, setArea] = useState("all");
  const orders = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);
  const list = floor.tables.filter((t) => area === "all" || t.areaId === area);
  return (
    <div className="flex flex-col gap-3">
      {floor.areas.length > 1 ? (
        <Pills
          value={area}
          onChange={setArea}
          items={[
            { value: "all", label: "Tất cả" },
            ...floor.areas.map((a) => ({ value: a.id, label: a.name })),
          ]}
        />
      ) : null}
      <div
        className={cn(
          "grid grid-cols-[repeat(auto-fill,minmax(min(100%,128px),1fr))] gap-2.5",
          Array.isArray(value) &&
            "thin-scroll max-h-[220px] overflow-y-auto p-0.5 sm:max-h-[clamp(160px,100dvh-526px,322px)]",
        )}
      >
        {list.map((t) => {
          const info = tableInfo(floor, orders, t.id, selfId);
          const index = Array.isArray(value) ? value.indexOf(t.id) : -1;
          const on = Array.isArray(value) ? index !== -1 : value === t.id;
          const off = info.state === "self" || (!on && (disable?.(info.state) ?? false));
          const booking =
            Array.isArray(value) && info.state === "free"
              ? floor.bookings.find((b) => b.tableId === t.id)
              : null;
          const busy = info.state === "busy" || info.state === "joined";
          return (
            <button
              key={t.id}
              type="button"
              disabled={off}
              onClick={() => onPick(t.id, info.state)}
              aria-pressed={on}
              aria-label={`${t.name}, ${info.sub}`}
              data-testid={`dich-${t.name}`}
              className={cn(
                "flex min-h-[72px] flex-col rounded-[14px] border-[1.5px] px-3 py-2.5 text-left transition-colors disabled:opacity-50",
                on
                  ? busy
                    ? "border-2 border-warn-500 bg-warn-50"
                    : "border-2 border-brand-700 bg-brand-50"
                  : info.state === "self"
                    ? "border-dashed border-brand-700 bg-white"
                    : busy
                      ? "border-brand-200 bg-[#f7fbf9] hover:border-brand-600"
                      : "border-line-2 bg-white hover:border-line-strong",
              )}
            >
              <span className="flex w-full min-w-0 items-center justify-between gap-1 text-[17px] font-bold">
                <span className="min-w-0 wrap-anywhere">{t.name}</span>
                {index >= 0 && !busy && (
                  <span
                    aria-hidden
                    className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-700 text-xs text-white"
                  >
                    {index + 1}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "mt-auto text-xs font-semibold",
                  info.state === "free" ? "text-brand-700" : busy ? "text-warn-900" : "text-subtle",
                )}
              >
                {subOf ? subOf(info.state, info.sub) : info.sub}
                {Array.isArray(value) && info.state === "free" && ` · ${t.seats} ghế`}
              </span>
              {booking && (
                <span className="text-xs font-semibold text-gold-900">
                  Đặt {formatTime(booking.startAt)} · {booking.guests} khách
                </span>
              )}
              {Array.isArray(value) && !!t.qrPending && (
                <span className="text-xs font-semibold text-gold-900">
                  QR · {t.qrPending} món chờ
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Gọi một thao tác bàn; lỗi hiện thông báo, sơ đồ bàn tải lại để thấy tình trạng mới nhất. */
function useRun() {
  const { mutate, reloadFloor } = usePos();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: (o: OrderView) => Promise<T>, ok?: string) => {
    setBusy(true);
    try {
      const r = await mutate(fn, ok ? { ok } : undefined);
      await reloadFloor();
      return r;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

// ───────────────────────────── Chuyển bàn ─────────────────────────────

function useTableNotice() {
  const { setup, kitchenScreen, kitchenPrint } = usePos();
  const [checked, setNotice] = useState(setup.settings.tableNotice);
  const canNotify = kitchenScreen || kitchenPrint;
  return { canNotify, notice: canNotify && checked, setNotice };
}

function MoveTab({ order, onClose }: { order: OrderView; onClose: () => void }) {
  const { floor, selectOrder } = usePos();
  const title = useOrderTitle();
  const { busy, run } = useRun();
  const dineIn = order.type === "DINE_IN";
  const paid = order.totals.paidTotal > 0;
  const multiple = order.tables.length > 1;
  // Không chọn riêng bàn nào nghĩa là di chuyển cả đơn, kể cả khi đang ngồi nhiều bàn.
  const [fromId, setFromId] = useState<string | null>(null);
  const [busyTarget, setBusyTarget] = useState<string | null>(null);
  const { canNotify, notice, setNotice } = useTableNotice();
  const orders = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);
  const occupied =
    busyTarget && floor.tables.some((t) => t.id === busyTarget && t.orderIds.length)
      ? tableInfo(floor, orders, busyTarget, order.id)
      : null;
  const destination = useTableGroup([]);
  const { extraIds: targets, invalid, name } = destination;
  const whole = dineIn && !fromId;
  const maxTargets = paid ? MAX_ORDER_TABLES - order.tables.length : MAX_ORDER_TABLES;
  const fromName = order.tables.find((t) => t.id === fromId)?.name ?? title;
  const targetName = occupied && busyTarget ? name(busyTarget) : targets.map(name).join(" + ");
  const targetLabel = targets.length > 1 ? `${targets.length} bàn` : targetName;
  const sentCount = order.items.filter(
    (i) => !["DRAFT", "CANCELLED", "PENDING_CONFIRM"].includes(i.status),
  ).length;
  const pickSource = (id: string | null) => {
    if (id === fromId) return;
    setFromId(id);
    setBusyTarget(null);
    destination.selectOnly(null);
  };
  const pickTarget = (id: string, state: TableState) => {
    if (targets.includes(id)) {
      destination.toggle(id);
      return;
    }
    if (state === "busy") {
      setBusyTarget(id);
      return;
    }
    if (state !== "free") return;
    setBusyTarget(null);
    if (whole) destination.toggle(id);
    else destination.selectOnly(id);
  };

  const move = async (mode: "move" | "attach") => {
    if (!targets.length || invalid || busy) return;
    const change =
      mode === "attach"
        ? { mode, toTableIds: targets }
        : fromId
          ? { mode, fromTableId: fromId, toTableId: targets[0], notifyKitchen: notice }
          : { mode: "moveAll", toTableIds: targets, notifyKitchen: notice };
    const r = dineIn
      ? await run(
          (o) =>
            apiFetch(`/api/orders/${o.id}/move`, { body: { version: order.version, ...change } }),
          mode === "move"
            ? `Đã chuyển ${fromName} sang ${targetName}`
            : `Đã ghép thêm ${targetName} vào đơn`,
        )
      : await run(
          (o) =>
            apiFetch(`/api/orders/${o.id}/type`, {
              body: {
                version: o.version,
                type: "DINE_IN",
                tableId: targets[0],
                notifyKitchen: notice,
              },
            }),
          `Đã chuyển ${title} sang ${targetName}`,
        );
    if (r) onClose();
  };
  const toTakeaway = async () => {
    const r = await run(
      (o) =>
        apiFetch(`/api/orders/${o.id}/type`, {
          body: { version: o.version, type: "TAKEAWAY", notifyKitchen: notice },
        }),
      `${title} đã chuyển sang mang về`,
    );
    if (r) onClose();
  };
  const detach = async (tableId: string, name: string) => {
    await run(
      (o) =>
        apiFetch(`/api/orders/${o.id}/tables/${tableId}?version=${o.version}`, {
          method: "DELETE",
        }),
      `Đã bỏ ${name} khỏi đơn`,
    );
  };
  const mergeInto = async (targetOrderId: string) => {
    const r = await run(
      (o) =>
        apiFetch(`/api/orders/${targetOrderId}/merge`, {
          body: { sourceOrderIds: [o.id], keepTables: false, notifyKitchen: notice },
          idempotencyKey: newKey("merge"),
        }),
      `Đã ghép ${title} vào ${targetName}`,
    );
    if (r) {
      onClose();
      selectOrder(targetOrderId);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-muted">
          <Users size={17} aria-hidden />
          {order.guestCount} khách · {sentCount} món đã chốt
        </div>
        {dineIn && !paid && (
          <Button size="sm" onClick={() => void toTakeaway()} disabled={busy}>
            Đổi sang mang về
          </Button>
        )}
      </div>
      {paid && (
        <Blocked
          text={
            dineIn
              ? "Đơn đã thu một phần. Bạn có thể ghép thêm bàn trống nhưng không thể chuyển bàn."
              : "Đơn đã thu một phần nên không thể đổi sang tại bàn."
          }
        />
      )}

      {multiple && (
        <div>
          <StepTitle hint="bấm × để trả riêng một bàn">
            {paid ? "Bàn hiện tại" : "Chuyển từ"}
          </StepTitle>
          <div role="group" aria-label="Chọn bàn cần chuyển" className="flex flex-wrap gap-2">
            {!paid && (
              <Button
                size="md"
                variant={whole ? "primary" : "outline"}
                aria-pressed={whole}
                disabled={busy}
                onClick={() => pickSource(null)}
              >
                Chuyển cả nhóm
              </Button>
            )}
            {order.tables.map((t) => (
              <span
                key={t.id}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-ctl border text-sm font-semibold",
                  fromId === t.id
                    ? "border-brand-700 bg-brand-50 text-brand-800"
                    : "border-line-2 bg-white",
                )}
              >
                <button
                  type="button"
                  aria-pressed={fromId === t.id}
                  disabled={paid || busy}
                  onClick={() => pickSource(t.id)}
                  className="self-stretch pl-3 pr-2"
                >
                  {paid ? t.name : `Chỉ ${t.name}`}
                </button>
                <button
                  type="button"
                  onClick={() => void detach(t.id, t.name)}
                  aria-label={`Bỏ ${t.name} khỏi đơn`}
                  disabled={busy}
                  className="flex size-9 items-center justify-center rounded-ctl text-subtle hover:bg-sunk-2"
                >
                  <X size={15} aria-hidden />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <StepTitle
          hint={
            whole
              ? paid
                ? "giữ các bàn đang ngồi"
                : "chọn một hoặc nhiều bàn trống, bàn đầu tiên là bàn chính"
              : dineIn
                ? "các bàn khác vẫn giữ nguyên"
                : "đơn mang về sẽ thành đơn tại bàn"
          }
        >
          {paid && dineIn ? "Ghép thêm bàn" : "Chọn bàn đích"}
        </StepTitle>
        <TableGrid
          selfId={order.id}
          value={occupied && busyTarget ? [busyTarget] : targets}
          onPick={pickTarget}
          disable={(state) =>
            busy ||
            state === "joined" ||
            (state === "busy" && (paid || targets.length > 0)) ||
            (whole && targets.length >= maxTargets)
          }
        />
      </div>

      {occupied && (
        <div className="rounded-[14px] border border-warn-500/50 bg-warn-50 px-4 py-3">
          <div className="font-bold text-warn-900">{targetName} đang có khách</div>
          <p className="mt-0.5 text-sm text-ink-2">
            Ghép đơn sẽ chuyển toàn bộ món của {title} vào đơn ở {targetName} và đóng đơn hiện tại.
          </p>
          {occupied.others.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {occupied.others.map((o) => (
                <Button
                  key={o.id}
                  variant="gold"
                  disabled={busy || paid || o.paidTotal > 0}
                  onClick={() => void mergeInto(o.id)}
                >
                  Ghép vào {o.code} · {formatMoney(o.total)}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      <Actions
        summary={
          targets.length > 0 && (
            <div className="thin-scroll flex max-h-[20dvh] w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 overflow-y-auto text-sm">
              <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                <span className="wrap-anywhere">{fromName}</span>
                {paid ? (
                  <Plus size={16} className="shrink-0" aria-hidden />
                ) : (
                  <ArrowRight size={16} className="shrink-0" aria-hidden />
                )}
              </span>
              {targets.map((id) => (
                <button
                  type="button"
                  key={id}
                  disabled={busy}
                  aria-label={`Bỏ chọn ${name(id)}`}
                  onClick={() => destination.toggle(id)}
                  className={cn(
                    "inline-flex min-h-9 max-w-full items-center gap-2 rounded-lg border px-2.5 font-semibold",
                    destination.unavailable.includes(id)
                      ? "border-danger-100 bg-danger-50 text-danger-700"
                      : "border-brand-200 bg-brand-50 text-brand-800",
                  )}
                >
                  {name(id)} <X size={14} className="shrink-0" aria-hidden />
                </button>
              ))}
              {invalid ? (
                <p role="alert" className="font-semibold text-danger-700">
                  {destination.unavailable.map(name).join(", ")} không còn trống. Bỏ chọn bàn này để
                  tiếp tục.
                </p>
              ) : (
                <p aria-live="polite" className="ml-auto text-muted">
                  {targets.length > 1 && !paid && <>{name(targets[0])} là bàn chính · </>}
                  {destination.seats} ghế
                  {paid
                    ? " · Giữ các bàn cũ"
                    : whole
                      ? ` · Trả ${order.tables.length} bàn cũ khi chuyển`
                      : fromId
                        ? " · Giữ các bàn còn lại"
                        : ""}
                </p>
              )}
            </div>
          )
        }
        note={
          canNotify && sentCount > 0 && !paid ? (
            <NoticeBox checked={notice} onChange={setNotice} text="Báo bếp khi chuyển bàn" />
          ) : null
        }
      >
        <Button size="lg" onClick={onClose} disabled={busy}>
          Hủy
        </Button>
        {occupied ? (
          <>
            <Button size="lg" onClick={() => setBusyTarget(null)}>
              Chọn bàn khác
            </Button>
            {occupied.others.length === 1 && (
              <Button
                size="lg"
                variant="gold"
                loading={busy}
                disabled={paid || occupied.others[0].paidTotal > 0}
                onClick={() => void mergeInto(occupied.others[0].id)}
              >
                Ghép {title} vào {targetName}
              </Button>
            )}
          </>
        ) : (
          <>
            {whole &&
              targets.length > 0 &&
              order.tables.length + targets.length <= MAX_ORDER_TABLES && (
                <Button
                  size="lg"
                  variant={paid ? "primary" : "soft"}
                  loading={busy}
                  disabled={invalid}
                  onClick={() => void move("attach")}
                >
                  Ghép thêm {targetLabel}
                </Button>
              )}
            {(!paid || !targets.length) && (
              <Button
                size="lg"
                variant="primary"
                loading={busy}
                disabled={paid || invalid || targets.length === 0}
                onClick={() => void move("move")}
                data-testid="xac-nhan-chuyen"
              >
                {targets.length ? `Chuyển sang ${targetLabel}` : "Chọn bàn đích"}
              </Button>
            )}
          </>
        )}
      </Actions>
    </div>
  );
}

// ───────────────────────────── Ghép bàn ─────────────────────────────

type MergeProps = { order: OrderView; onClose: () => void };

function MergeTab({ order, onClose }: MergeProps) {
  const [joining, setJoining] = useState(true);
  if (order.type !== "DINE_IN") return <MergeOrdersTab order={order} onClose={onClose} />;
  return (
    <>
      <div
        role="group"
        aria-label="Cách ghép"
        className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-sunk p-1"
      >
        {[
          { free: true, label: "Ghép bàn trống", Icon: Link2 },
          { free: false, label: "Gộp đơn đang mở", Icon: ReceiptText },
        ].map(({ free, label, Icon }) => (
          <button
            type="button"
            key={label}
            aria-pressed={joining === free}
            onClick={() => setJoining(free)}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold",
              joining === free ? "bg-white text-brand-800 shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            <Icon size={17} className="hidden sm:block" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      {joining ? (
        <JoinTables order={order} onClose={onClose} />
      ) : (
        <MergeOrdersTab order={order} onClose={onClose} />
      )}
    </>
  );
}

function JoinTables({ order, onClose }: MergeProps) {
  const group = useTableGroup(order.tables.map((t) => t.id));
  const { busy, run } = useRun();
  const { extraIds, invalid } = group;
  const join = async () => {
    if (!extraIds.length || invalid || busy) return;
    const r = await run(
      (o) =>
        apiFetch(`/api/orders/${o.id}/move`, {
          body: { version: o.version, mode: "attach", toTableIds: extraIds },
        }),
      `Đã ghép ${group.all.map(group.name).join(" + ")}`,
    );
    if (r) onClose();
  };
  return (
    <>
      <p className="mb-3 text-sm text-muted">
        Chọn thêm bàn cho cùng nhóm khách. Giữ bàn hiện tại, số khách và các món đã gọi.
      </p>
      <FreeTablePicker group={group} />
      <Actions
        note={
          <span className="text-sm text-muted">
            {order.guestCount} khách · {group.seats} ghế
          </span>
        }
      >
        <Button size="lg" disabled={busy} onClick={onClose}>
          Hủy
        </Button>
        <Button
          size="lg"
          variant="primary"
          disabled={!extraIds.length || invalid}
          loading={busy}
          onClick={() => void join()}
          data-testid="xac-nhan-ghep-ban-trong"
        >
          {extraIds.length === 1
            ? `Ghép thêm ${group.name(extraIds[0])}`
            : extraIds.length
              ? `Ghép thêm ${extraIds.length} bàn`
              : "Ghép bàn"}
        </Button>
      </Actions>
    </>
  );
}

function MergeOrdersTab({ order, onClose }: MergeProps) {
  const { floor, selectOrder } = usePos();
  const { busy, run } = useRun();
  const paid = order.totals.paidTotal > 0;
  // Đơn từ app không ghép (2.7.1)
  const open = floor.orders.filter((o) => !o.appOrderCode);
  const [target, setTarget] = useState<string | null>(paid ? order.id : null);
  const [sources, setSources] = useState<string[]>(paid ? [] : [order.id]);
  const groupName = useId();
  const [keep, setKeep] = useState(false);
  const { canNotify, notice, setNotice } = useTableNotice();
  const byId = new Map(open.map((o) => [o.id, o]));
  // Bàn có nhiều hóa đơn: thêm mã đơn để phân biệt
  const label = (o: FloorOrder) => {
    const name = orderLabel(o, floor);
    return open.some((x) => x.id !== o.id && orderLabel(x, floor) === name)
      ? `${name} · ${o.code}`
      : name;
  };
  const targetOrder = target ? byId.get(target) : undefined;
  const chosen = sources.map((id) => byId.get(id)).filter((o): o is FloorOrder => !!o);
  const srcNames = chosen.length ? chosen.map(label).join(", ") : "Đơn nguồn";
  // Bàn nguồn sẽ trống nếu giải phóng (bàn đơn đích cũng đang ngồi thì không tính)
  const freeable = [
    ...new Set(
      chosen.flatMap((o) => o.tableIds).filter((id) => !targetOrder?.tableIds.includes(id)),
    ),
  ];
  const freeableNames = freeable
    .map((id) => floor.tables.find((t) => t.id === id)?.name ?? "")
    .join(", ");
  const seatsAfter = targetOrder
    ? [
        ...targetOrder.tableIds,
        ...(keep
          ? chosen.flatMap((o) => o.tableIds).filter((id) => !targetOrder.tableIds.includes(id))
          : []),
      ]
    : [];
  const total = (targetOrder?.total ?? 0) + chosen.reduce((s, o) => s + o.total, 0);
  const toggle = (id: string) =>
    setSources((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const pickTarget = (id: string) => {
    setTarget(id);
    setSources((s) => s.filter((x) => x !== id));
  };
  // Bếp chỉ cần phiếu báo khi món đổi chỗ (hai hóa đơn cùng một bàn ghép lại thì không)
  const hasSent =
    !!targetOrder &&
    chosen.some(
      (o) =>
        o.type !== targetOrder.type ||
        o.tableIds.length === 0 ||
        o.tableIds.some((id) => !targetOrder.tableIds.includes(id)),
    );

  const merge = async () => {
    if (!target) return;
    const r = await run(
      () =>
        apiFetch(`/api/orders/${target}/merge`, {
          body: { sourceOrderIds: sources, keepTables: keep, notifyKitchen: notice },
          idempotencyKey: newKey("merge"),
        }),
      `Đã ghép ${srcNames} vào ${targetOrder ? label(targetOrder) : "đơn đích"}`,
    );
    if (r) {
      onClose();
      selectOrder(target);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <StepTitle hint="một hoặc nhiều">1. Chọn đơn nguồn</StepTitle>
        <div className="grid gap-2 sm:grid-cols-2">
          {open.map((o) => {
            const on = sources.includes(o.id);
            const isTarget = target === o.id;
            const partial = o.paidTotal > 0;
            return (
              <label key={o.id} className="choice-row">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={isTarget || partial}
                  onChange={() => toggle(o.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">
                    {label(o)}
                    {isTarget ? (
                      <span className="font-semibold text-subtle"> · đơn đích</span>
                    ) : null}
                    {o.id === order.id ? (
                      <span className="font-semibold text-brand-700"> · đang xem</span>
                    ) : null}
                  </span>
                  <span
                    className={cn("block text-xs", partial ? "text-danger-700" : "text-subtle")}
                  >
                    {partial
                      ? "Đã thu một phần · chỉ làm đơn đích được"
                      : `${o.code} · ${o.guestCount} khách${o.provisional ? " · đã in tạm tính" : ""}`}
                  </span>
                </span>
                <span className="num font-semibold">{formatMoney(o.total)}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div>
        <StepTitle hint="nhận toàn bộ món">2. Chọn đơn đích</StepTitle>
        <div className="flex flex-wrap gap-2">
          {open.map((o) => (
            <button
              key={o.id}
              type="button"
              disabled={sources.includes(o.id)}
              onClick={() => pickTarget(o.id)}
              aria-pressed={target === o.id}
              className={cn(
                "h-11 rounded-full border px-4 text-[15px] font-semibold disabled:opacity-40",
                target === o.id
                  ? "border-brand-950 bg-brand-950 text-white"
                  : "border-line-2 bg-white hover:bg-sunk",
              )}
            >
              {label(o)}
            </button>
          ))}
        </div>
      </div>

      {freeable.length ? (
        <div>
          <StepTitle>3. Bàn của đơn nguồn</StepTitle>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              [false, "Giải phóng bàn nguồn", `${freeableNames} trở về trống ngay sau khi ghép.`],
              [
                true,
                "Giữ bàn nguồn, gắn vào đơn đích",
                "Nhóm khách ngồi nhiều bàn, một hóa đơn chung.",
              ],
            ].map(([v, t, d]) => (
              <label key={String(v)} className="choice-row items-start py-3">
                <input
                  className="mt-0.5"
                  type="radio"
                  name={groupName}
                  checked={keep === v}
                  onChange={() => setKeep(v as boolean)}
                />
                <span>
                  <span className="block font-bold">{t as string}</span>
                  <span className="block text-[13px] text-subtle">{d as string}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ) : null}

      {targetOrder && chosen.length ? (
        <div className="rounded-[14px] border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm">
          <div className="font-bold">
            Sau khi ghép: {label(targetOrder)}
            {seatsAfter.length
              ? ` ngồi ${seatsAfter.map((id) => floor.tables.find((t) => t.id === id)?.name ?? "").join(", ")}`
              : ""}
          </div>
          <div className="mt-1 text-ink-2">
            Trước:{" "}
            {[...chosen.map((o) => formatMoney(o.total)), formatMoney(targetOrder.total)].join(
              " + ",
            )}{" "}
            = {formatMoney(total)} · Sau: {label(targetOrder)} {formatMoney(total)}đ
          </div>
          <div className="mt-1 font-semibold text-brand-700">
            ✓ Tổng tiền khớp · món đã chốt giữ nguyên · đơn nguồn đóng với trạng thái “đã ghép”
          </div>
        </div>
      ) : null}

      {paid ? (
        <p className="text-[13px] text-subtle">
          Đơn đang xem đã thu tiền một phần: chỉ ghép đơn khác vào đơn này được.
        </p>
      ) : null}

      <Actions
        note={
          canNotify && hasSent && targetOrder ? (
            <NoticeBox
              checked={notice}
              onChange={setNotice}
              text={`Báo bếp: “${srcNames} ghép vào ${label(targetOrder)}”`}
            />
          ) : null
        }
      >
        <Button size="lg" onClick={onClose}>
          Hủy
        </Button>
        <Button
          size="lg"
          variant="primary"
          loading={busy}
          disabled={!target || sources.length === 0}
          onClick={() => void merge()}
          data-testid="xac-nhan-ghep"
        >
          {!target
            ? "Chọn đơn đích"
            : sources.length === 0
              ? "Chọn ít nhất một đơn nguồn"
              : `Ghép ${sources.length} đơn vào ${targetOrder ? label(targetOrder) : ""}`}
        </Button>
      </Actions>
    </div>
  );
}

// ───────────────────────────── Tách bàn, tách hóa đơn ─────────────────────────────

const billableOf = (l: OrderLine) => Math.round((l.quantity - l.returnedQty) * 1000) / 1000;
const wholeOnly = (l: OrderLine) => l.byWeight || l.children.length > 0;

function SplitTab({
  order,
  pay = false,
  onClose,
}: {
  order: OrderView;
  pay?: boolean;
  onClose: () => void;
}) {
  const { floor, selectOrder, setDialog } = usePos();
  const title = useOrderTitle();
  const { busy, run } = useRun();
  const paid = order.totals.paidTotal > 0;
  const [mode, setMode] = useState<"table" | "bill">(pay ? "bill" : "table");
  const [take, setTake] = useState<Record<string, number>>({});
  const [target, setTarget] = useState<string | null>(null);
  const [targetOrder, setTargetOrder] = useState<string | null>(null);
  const [guests, setGuests] = useState(order.guestCount > 1 ? 1 : 0);
  const { canNotify, notice, setNotice } = useTableNotice();
  const orders = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);

  const lines = order.items.filter(
    (l) => !["CANCELLED", "PENDING_CONFIRM"].includes(l.status) && billableOf(l) > 0,
  );
  const amountOf = (l: OrderLine, q: number) =>
    q >= billableOf(l) ? l.amount : Math.round((l.amount * q) / billableOf(l));
  const picked = lines.filter((l) => (take[l.id] ?? 0) > 0);
  const moved = picked.reduce((s, l) => s + amountOf(l, take[l.id]), 0);
  const left = lines.some((l) => billableOf(l) - (take[l.id] ?? 0) > 0);
  const kept = order.totals.itemsTotal - moved;
  const set = (l: OrderLine, v: number) =>
    setTake((t) => ({ ...t, [l.id]: Math.max(0, Math.min(billableOf(l), v)) }));

  const info = target ? tableInfo(floor, orders, target, order.id) : null;
  // Bàn đang ngồi mà có hóa đơn khác: chỉ nhận vào hóa đơn đó (chọn rõ hóa đơn)
  const receivers = info ? info.others.filter((o) => o.paidTotal === 0) : [];
  const receiver =
    targetOrder && receivers.some((o) => o.id === targetOrder)
      ? targetOrder
      : receivers.length === 1
        ? receivers[0].id
        : null;
  const targetName = floor.tables.find((t) => t.id === target)?.name ?? "";
  const into = info && info.others.length > 0;
  const tableReady =
    mode === "bill" || (!!info && (info.others.length === 0 ? info.state === "free" : !!receiver));
  const ok = picked.length > 0 && left && tableReady && !paid;
  const count = picked.reduce((s, l) => s + (wholeOnly(l) ? 1 : take[l.id]), 0);
  const label = pay
    ? `Tách ${qtyText(count)} món và thanh toán`
    : mode === "bill"
      ? `Tạo hóa đơn mới với ${qtyText(count)} món`
      : into
        ? `Tách ${qtyText(count)} món vào đơn ${targetName}`
        : `Tách ${qtyText(count)} món sang ${targetName}`;
  const sentPicked = picked.some((l) => ["SENT", "PREPARING", "READY"].includes(l.status));

  const split = async () => {
    const r = await run((o) =>
      apiFetch<{ targetOrderId: string; targetCode: string; discountNotice: string | null }>(
        `/api/orders/${o.id}/split`,
        {
          body: {
            version: o.version,
            lines: picked.map((l) => ({ itemId: l.id, quantity: String(take[l.id]) })),
            target:
              mode === "bill"
                ? { kind: "bill" }
                : { kind: "table", tableId: target, orderId: into ? receiver : null },
            guests,
            notifyKitchen: notice,
          },
          idempotencyKey: newKey("split"),
        },
      ),
    );
    if (r && pay) {
      // Thanh toán trước một số món: chuyển sang hóa đơn vừa tách và mở màn thanh toán của nó
      toast.success(
        `Đã tách ${qtyText(count)} món sang hóa đơn ${r.targetCode}`,
        `${title} vẫn giữ phần còn lại để thanh toán sau.`,
      );
      if (r.discountNotice) toast.info("Kiểm tra lại giảm giá", r.discountNotice);
      onClose();
      const id = r.targetOrderId;
      selectOrder(id, { then: () => setDialog({ kind: "payment", orderId: id }) });
      return;
    }
    if (r) {
      toast.success(
        mode === "bill"
          ? `${title} giờ có thêm hóa đơn ${r.targetCode}`
          : `Đã tách ${qtyText(count)} món sang ${targetName}`,
        mode === "bill"
          ? "Mỗi hóa đơn in tạm tính và thanh toán riêng."
          : `Đơn nhận món: ${r.targetCode}`,
      );
      // Giảm giá cả đơn theo số tiền ở lại đơn gốc: nhắc thu ngân kiểm tra (KE-HOACH 5.7)
      if (r.discountNotice) toast.info("Kiểm tra lại giảm giá", r.discountNotice);
      onClose();
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        {pay ? (
          <p className="text-sm text-muted">
            Chọn món khách muốn trả trước. Các món này sang một hóa đơn mới để thu ngay; phần còn
            lại giữ ở {title}.
          </p>
        ) : (
          <div className="flex rounded-[13px] bg-sunk-2 p-1" role="tablist">
            {(
              [
                ["table", "Tách sang bàn khác"],
                ["bill", "Tách hóa đơn · cùng bàn"],
              ] as const
            ).map(([v, t]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={mode === v}
                onClick={() => setMode(v)}
                className={cn(
                  "min-h-11 rounded-ctl px-2 py-2 text-sm leading-snug font-semibold sm:px-4 sm:text-[15px]",
                  mode === v ? "bg-white text-ink shadow-sm" : "text-subtle hover:text-ink",
                )}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        {pay ? null : (
          <span className="text-[13px] text-subtle">
            Từ <b className="text-ink">{title}</b> · {order.code} ·{" "}
            {paid ? "đã thu một phần" : "chưa thu tiền"}
          </span>
        )}
      </div>

      {paid ? <Blocked text="Đơn đã thu tiền một phần nên không tách được." /> : null}

      <div>
        <StepTitle>1. Chọn món và số lượng cần tách</StepTitle>
        <div className="flex flex-col gap-2">
          {lines.map((l) => {
            const t = take[l.id] ?? 0;
            const max = billableOf(l);
            const st = lineStatus(l);
            return (
              <div
                key={l.id}
                data-testid="dong-tach"
                className={cn(
                  "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-card border px-3.5 py-2.5 max-sm:[&>:last-child]:col-span-full max-sm:[&>:last-child]:justify-self-end sm:grid-cols-[auto_minmax(0,1fr)_auto]",
                  t ? "border-brand-700 bg-brand-50" : "border-line",
                )}
              >
                <span className="num min-w-8 text-[15px] font-semibold sm:w-14">
                  {qtyText(max)}
                  {l.byWeight ? ` ${l.unit}` : " ×"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{l.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-subtle">
                    <span className={cn("rounded-[6px] px-1.5 py-0.5 font-semibold", st.cls)}>
                      {st.text}
                    </span>
                    {wholeOnly(l)
                      ? l.byWeight
                        ? "Món theo cân · chỉ tách nguyên dòng"
                        : "Combo · chỉ tách nguyên dòng"
                      : `${formatMoney(l.unitPrice + l.modifierTotal)} / ${l.unit}`}
                  </span>
                </span>
                {wholeOnly(l) ? (
                  <Button
                    variant={t ? "primary" : "outline"}
                    onClick={() => set(l, t ? 0 : max)}
                    aria-pressed={t > 0}
                  >
                    {t ? "✓ Tách cả dòng" : "Tách cả dòng"}
                  </Button>
                ) : (
                  <span className="flex items-center gap-2">
                    <span className="text-[13px] text-subtle">Tách</span>
                    <span className="flex items-center rounded-[11px] border border-line-2 bg-white">
                      <button
                        type="button"
                        aria-label={`Bớt ${l.name}`}
                        onClick={() => set(l, t - 1)}
                        className="flex h-10 w-10 items-center justify-center"
                      >
                        <Minus size={15} />
                      </button>
                      <span
                        className="num w-9 text-center text-[16px] font-bold"
                        data-testid="so-tach"
                      >
                        {qtyText(t)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Thêm ${l.name}`}
                        onClick={() => set(l, t + 1)}
                        className="flex h-10 w-10 items-center justify-center"
                      >
                        <Plus size={15} />
                      </button>
                    </span>
                    <button
                      type="button"
                      onClick={() => set(l, t === max ? 0 : max)}
                      className="num text-[13px] font-semibold text-brand-700"
                    >
                      / {qtyText(max)}
                    </button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-subtle">
          Combo và món theo cân chỉ tách nguyên dòng · topping, ghi chú, giảm giá từng món đi theo
          món · khách hàng được sao sang đơn mới · món đã chốt giữ nguyên trạng thái.
        </p>
      </div>

      {mode === "table" ? (
        <div>
          <StepTitle hint="bàn trống tạo đơn mới, bàn có khách nhập vào đơn đó">
            2. Chọn bàn nhận món
          </StepTitle>
          <TableGrid
            selfId={order.id}
            value={target}
            onPick={(id) => {
              setTarget(id);
              setTargetOrder(null);
            }}
            disable={(s) => s === "joined"}
            subOf={(s, sub) =>
              s === "free" ? "Trống · tạo đơn mới" : s === "busy" ? "Có khách · nhập vào đơn" : sub
            }
          />
          {info && info.others.length > 1 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">
                {targetName} có {info.others.length} hóa đơn, nhận vào:
              </span>
              {info.others.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  disabled={o.paidTotal > 0}
                  onClick={() => setTargetOrder(o.id)}
                  aria-pressed={receiver === o.id}
                  className={cn(
                    "h-10 rounded-full border px-3.5 text-sm font-semibold disabled:opacity-40",
                    receiver === o.id
                      ? "border-brand-950 bg-brand-950 text-white"
                      : "border-line-2 bg-white",
                  )}
                >
                  {o.code} · {formatMoney(o.total)}
                </button>
              ))}
            </div>
          ) : null}
          {info && info.others.length === 1 && info.others[0].paidTotal > 0 ? (
            <p className="mt-2 text-sm text-danger-700">
              Đơn của {targetName} đã thu một phần, không nhận món tách được.
            </p>
          ) : null}
        </div>
      ) : (
        <div>
          <StepTitle>2. Chuyển sang hóa đơn</StepTitle>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-[14px] border border-line px-4 py-3">
              <div className="font-bold">Hóa đơn gốc · {order.code}</div>
              <div className="text-[13px] text-subtle">Giữ lại phần còn lại</div>
            </div>
            <div className="rounded-[14px] border-2 border-dashed border-brand-700 bg-brand-50 px-4 py-3">
              <div className="font-bold text-brand-700">+ Hóa đơn mới · vẫn ở {title}</div>
              <div className="text-[13px] text-subtle">Nhận {qtyText(count)} món</div>
            </div>
          </div>
          <p className="mt-2 text-xs text-subtle">
            {title} vẫn có khách; trên sơ đồ bàn hiện “2 hóa đơn”. Mỗi hóa đơn in tạm tính, thanh
            toán và in hóa đơn riêng; bàn chỉ trống khi mọi hóa đơn đã trả đủ.
          </p>
        </div>
      )}

      {order.guestCount > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">Số khách đi theo phần món tách</span>
          <span className="flex items-center rounded-[11px] border border-line-2 bg-white">
            <button
              type="button"
              aria-label="Bớt khách"
              onClick={() => setGuests((g) => Math.max(0, g - 1))}
              className="flex h-10 w-10 items-center justify-center"
            >
              <Minus size={15} />
            </button>
            <span className="num w-8 text-center font-bold">{guests}</span>
            <button
              type="button"
              aria-label="Thêm khách"
              onClick={() => setGuests((g) => Math.min(order.guestCount - 1, g + 1))}
              className="flex h-10 w-10 items-center justify-center"
            >
              <Plus size={15} />
            </button>
          </span>
          <span className="text-xs text-subtle">
            {title} còn {order.guestCount - guests} khách
          </span>
        </div>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-[14px] bg-sunk px-4 py-3">
          <div className="text-[13px] text-subtle">
            {mode === "bill" ? "Hóa đơn gốc" : `Đơn gốc · ${title}`}
          </div>
          <div className="num text-xl font-bold">{formatMoney(kept)}</div>
        </div>
        <div className="rounded-[14px] bg-brand-50 px-4 py-3">
          <div className="text-[13px] text-subtle">
            {mode === "bill"
              ? "Hóa đơn mới"
              : into
                ? `Nhập vào đơn ${targetName}`
                : `Đơn mới${target ? ` · ${targetName}` : ""}`}
          </div>
          <div className="num text-xl font-bold text-brand-700">+{formatMoney(moved)}</div>
          {picked.length ? (
            <div className="mt-0.5 text-xs text-subtle">
              {picked.map((l) => `${qtyText(take[l.id])} ${l.name}`).join(", ")}
            </div>
          ) : null}
        </div>
      </div>
      <p
        className={cn(
          "text-[13px] font-semibold",
          picked.length && left ? "text-brand-700" : "text-subtle",
        )}
      >
        {picked.length && left
          ? `✓ Khớp. Tiền hàng trước ${formatMoney(order.totals.itemsTotal)} = ${formatMoney(kept)} + ${formatMoney(moved)}. Phí và làm tròn tính lại theo từng đơn.`
          : picked.length
            ? "Phải để lại ít nhất một món ở đơn gốc. Muốn chuyển cả đơn thì dùng Chuyển bàn hoặc Ghép bàn."
            : "Chọn món cần tách."}
      </p>

      <Actions
        note={
          canNotify &&
          mode === "table" &&
          sentPicked &&
          target &&
          !order.tables.some((t) => t.id === target) ? (
            <NoticeBox
              checked={notice}
              onChange={setNotice}
              text={`Báo bếp: “${title} tách món sang ${targetName}”`}
            />
          ) : null
        }
      >
        <Button size="lg" onClick={onClose}>
          Hủy
        </Button>
        <Button
          size="lg"
          variant="primary"
          loading={busy}
          disabled={!ok}
          onClick={() => void split()}
          data-testid="xac-nhan-tach"
        >
          {!picked.length
            ? "Chọn món cần tách"
            : !left
              ? "Phải để lại ít nhất một món"
              : mode === "table" && !target
                ? "Chọn bàn nhận món"
                : label}
        </Button>
      </Actions>
    </div>
  );
}
