"use client";

import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Minus, Plus, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/field";
import { Pills, Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { formatMoney, formatQty } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useOrderTitle, usePos } from "./pos-app";
import { STATUS_LABEL } from "./order-panel";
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
          className="-mt-1 mb-4"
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
        <MoveTab order={order} onClose={onClose} />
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
function Actions({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-5 -mb-4 mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-line-soft bg-white px-5 py-3.5">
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
  value: string | null;
  onPick: (id: string) => void;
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
      <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-2.5">
        {list.map((t) => {
          const info = tableInfo(floor, orders, t.id, selfId);
          const off = info.state === "self" || (disable?.(info.state) ?? false);
          const on = value === t.id;
          const busy = info.state === "busy" || info.state === "joined";
          return (
            <button
              key={t.id}
              type="button"
              disabled={off}
              onClick={() => onPick(t.id)}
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
              <span className="text-[17px] font-bold">{t.name}</span>
              <span
                className={cn(
                  "mt-auto text-xs font-semibold",
                  info.state === "free" ? "text-brand-700" : busy ? "text-warn-900" : "text-subtle",
                )}
              >
                {subOf ? subOf(info.state, info.sub) : info.sub}
              </span>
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

function MoveTab({ order, onClose }: { order: OrderView; onClose: () => void }) {
  const { floor, setup, selectOrder } = usePos();
  const title = useOrderTitle();
  const { busy, run } = useRun();
  const dineIn = order.type === "DINE_IN";
  const paid = order.totals.paidTotal > 0;
  const [fromId, setFromId] = useState<string | null>(order.tables[0]?.id ?? null);
  const [target, setTarget] = useState<string | null>(null);
  const [notice, setNotice] = useState(setup.settings.tableNotice);
  const orders = useMemo(() => new Map(floor.orders.map((o) => [o.id, o])), [floor.orders]);
  const info = target ? tableInfo(floor, orders, target, order.id) : null;
  const targetName = floor.tables.find((t) => t.id === target)?.name ?? "";
  const fromName = order.tables.find((t) => t.id === fromId)?.name ?? title;
  const sentCount = order.items.filter(
    (i) => !["DRAFT", "CANCELLED", "PENDING_CONFIRM"].includes(i.status),
  ).length;

  const move = async (mode: "move" | "attach") => {
    const r = dineIn
      ? await run(
          (o) =>
            apiFetch(`/api/orders/${o.id}/move`, {
              body: {
                version: o.version,
                toTableId: target,
                fromTableId: order.tables.length > 1 ? fromId : null,
                mode,
                notifyKitchen: notice,
              },
            }),
          mode === "move"
            ? `Đã chuyển ${fromName} sang ${targetName}`
            : `Đã gắn thêm ${targetName} vào đơn`,
        )
      : await run(
          (o) =>
            apiFetch(`/api/orders/${o.id}/type`, {
              body: { version: o.version, type: "DINE_IN", tableId: target, notifyKitchen: notice },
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
      `Đã bỏ ${name} khỏi đơn, ${name} trở về trống`,
    );
    if (fromId === tableId) setFromId(order.tables.find((t) => t.id !== tableId)?.id ?? null);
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-[14px] bg-sunk px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] text-subtle">Đơn đang chuyển</div>
          <div className="text-lg font-bold">{title}</div>
          <div className="text-[13px] text-subtle">
            {order.code} · {order.guestCount} khách · {sentCount} món đã gửi bếp ·{" "}
            {formatMoney(order.totals.total)}đ
          </div>
        </div>
        {paid ? (
          <span className="rounded-[8px] bg-danger-50 px-2.5 py-1 text-xs font-semibold text-danger-700">
            Đã thu {formatMoney(order.totals.paidTotal)}đ · không chuyển được
          </span>
        ) : (
          <span className="rounded-[8px] bg-brand-100 px-2.5 py-1 text-xs font-semibold text-brand-700">
            Chưa thu tiền · được chuyển
          </span>
        )}
        {dineIn && !paid ? (
          <Button onClick={() => void toTakeaway()} disabled={busy}>
            Đổi sang mang về
          </Button>
        ) : null}
      </div>

      {paid ? (
        <Blocked text="Đơn đã thu tiền một phần nên không chuyển bàn, đổi loại đơn được. Vẫn gắn thêm bàn trống vào đơn được." />
      ) : null}

      {order.tables.length > 1 ? (
        <div>
          <StepTitle hint="bàn đầu là bàn chính">Đơn đang ngồi {order.tables.length} bàn</StepTitle>
          <div className="flex flex-wrap gap-2">
            {order.tables.map((t) => (
              <span
                key={t.id}
                className={cn(
                  "inline-flex h-11 items-center gap-1 rounded-full border pr-1 pl-4 text-[15px] font-semibold",
                  fromId === t.id
                    ? "border-brand-700 bg-brand-50 text-brand-700"
                    : "border-line-2 bg-white",
                )}
              >
                <button
                  type="button"
                  onClick={() => setFromId(t.id)}
                  aria-pressed={fromId === t.id}
                >
                  {fromId === t.id ? "Chuyển " : ""}
                  {t.name}
                </button>
                <button
                  type="button"
                  aria-label={`Bỏ ${t.name} khỏi đơn`}
                  disabled={busy}
                  onClick={() => void detach(t.id, t.name)}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-subtle hover:bg-sunk-2"
                >
                  <X size={15} />
                </button>
              </span>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-subtle">
            Chạm tên bàn để chọn bàn cần chuyển; bấm × để bỏ bàn đó khỏi đơn (bàn trở về trống).
          </p>
        </div>
      ) : null}

      <div>
        <StepTitle
          hint={
            dineIn
              ? "bàn trống được chuyển ngay; bàn có khách thì hỏi ghép"
              : "đơn mang về sẽ thành đơn tại bàn"
          }
        >
          Chọn bàn đích
        </StepTitle>
        <TableGrid
          selfId={order.id}
          value={target}
          onPick={setTarget}
          disable={(s) => s === "joined"}
        />
      </div>

      {info && (info.state === "busy" || info.state === "joined") ? (
        <div className="rounded-[14px] border border-warn-500/50 bg-warn-50 px-4 py-3">
          <div className="font-bold text-warn-900">{targetName} đang có khách</div>
          <p className="mt-0.5 text-sm text-ink-2">
            Không chuyển chồng lên bàn đang có khách được. Ghép đơn {title} vào đơn của {targetName}
            ? Toàn bộ món chuyển sang, {title} trở về trống.
          </p>
          {paid ? (
            <p className="mt-1 text-sm text-danger-700">
              Đơn đã thu tiền một phần nên không ghép vào đơn khác được.
            </p>
          ) : null}
          {info.others.length > 1 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {info.others.map((o) => (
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
          ) : null}
        </div>
      ) : info?.state === "free" ? (
        <ul className="flex flex-col gap-1 rounded-[14px] border border-line px-4 py-3 text-sm text-ink-2">
          <li>{dineIn ? `${fromName} trở về trống; ` : ""}đơn, khách hàng và tiền giữ nguyên.</li>
          {sentCount ? (
            <li>{sentCount} món đã gửi bếp giữ nguyên trạng thái, bếp không phải làm lại.</li>
          ) : null}
          <li>Ghi nhật ký người chuyển, giờ chuyển, từ đâu sang đâu.</li>
        </ul>
      ) : null}

      <Actions
        note={
          sentCount && (!info || info.state === "free" || !paid) ? (
            <NoticeBox
              checked={notice}
              onChange={setNotice}
              text={
                !target
                  ? "In phiếu báo cho bếp"
                  : info?.state === "free"
                    ? `In phiếu báo cho bếp: “${dineIn ? fromName : title} chuyển sang ${targetName}”`
                    : `In phiếu báo cho bếp: “${title} ghép vào ${targetName}”`
              }
            />
          ) : null
        }
      >
        <Button size="lg" onClick={onClose}>
          Hủy
        </Button>
        {info?.state === "free" ? (
          <>
            {dineIn ? (
              <Button size="lg" variant="soft" loading={busy} onClick={() => void move("attach")}>
                Gắn thêm {targetName} vào đơn
              </Button>
            ) : null}
            <Button
              size="lg"
              variant="primary"
              loading={busy}
              disabled={paid}
              onClick={() => void move("move")}
              data-testid="xac-nhan-chuyen"
            >
              Chuyển sang {targetName}
            </Button>
          </>
        ) : info && info.others.length === 1 ? (
          <>
            <Button size="lg" onClick={() => setTarget(null)}>
              Chọn bàn khác
            </Button>
            <Button
              size="lg"
              variant="gold"
              loading={busy}
              disabled={paid || info.others[0].paidTotal > 0}
              onClick={() => void mergeInto(info.others[0].id)}
            >
              Ghép {title} vào {targetName}
            </Button>
          </>
        ) : (
          <Button size="lg" variant="primary" disabled>
            Chạm một bàn để chọn
          </Button>
        )}
      </Actions>
    </div>
  );
}

// ───────────────────────────── Ghép bàn ─────────────────────────────

function MergeTab({ order, onClose }: { order: OrderView; onClose: () => void }) {
  const { floor, setup, selectOrder } = usePos();
  const { busy, run } = useRun();
  const paid = order.totals.paidTotal > 0;
  // Đơn từ app không ghép (2.7.1)
  const open = floor.orders.filter((o) => !o.appOrderCode);
  const [target, setTarget] = useState<string | null>(paid ? order.id : null);
  const [sources, setSources] = useState<string[]>(paid ? [] : [order.id]);
  const [keep, setKeep] = useState(false);
  const [notice, setNotice] = useState(setup.settings.tableNotice);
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
              <button
                key={o.id}
                type="button"
                disabled={isTarget || partial}
                onClick={() => toggle(o.id)}
                aria-pressed={on}
                className={cn(
                  "flex items-center gap-3 rounded-[14px] border px-3.5 py-2.5 text-left",
                  on
                    ? "border-brand-700 bg-brand-50"
                    : isTarget
                      ? "border-line bg-sunk"
                      : "border-line hover:bg-sunk",
                  partial && !isTarget && "opacity-60",
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-[1.5px]",
                    on ? "border-brand-700 bg-brand-700 text-white" : "border-line-strong bg-white",
                  )}
                >
                  {on ? <Check size={14} strokeWidth={3} /> : null}
                </span>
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
              </button>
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
              <button
                key={String(v)}
                type="button"
                aria-pressed={keep === v}
                onClick={() => setKeep(v as boolean)}
                className={cn(
                  "flex gap-3 rounded-[14px] border px-4 py-3 text-left",
                  keep === v ? "border-brand-700 bg-brand-50" : "border-line hover:bg-sunk",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 h-5 w-5 shrink-0 rounded-full border-[1.5px]",
                    keep === v ? "border-[6px] border-brand-700" : "border-line-strong",
                  )}
                />
                <span>
                  <span className="block font-bold">{t as string}</span>
                  <span className="block text-[13px] text-subtle">{d as string}</span>
                </span>
              </button>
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
            ✓ Tổng tiền khớp · món đã gửi bếp giữ nguyên · đơn nguồn đóng với trạng thái “đã ghép”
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
          hasSent && targetOrder ? (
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
  const { floor, setup, selectOrder, setDialog } = usePos();
  const title = useOrderTitle();
  const { busy, run } = useRun();
  const paid = order.totals.paidTotal > 0;
  const [mode, setMode] = useState<"table" | "bill">(pay ? "bill" : "table");
  const [take, setTake] = useState<Record<string, number>>({});
  const [target, setTarget] = useState<string | null>(null);
  const [targetOrder, setTargetOrder] = useState<string | null>(null);
  const [guests, setGuests] = useState(order.guestCount > 1 ? 1 : 0);
  const [notice, setNotice] = useState(setup.settings.tableNotice);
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
                  "h-10 rounded-[10px] px-4 text-[15px] font-semibold",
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
            const st = STATUS_LABEL[l.status] ?? STATUS_LABEL.SENT;
            return (
              <div
                key={l.id}
                data-testid="dong-tach"
                className={cn(
                  "flex flex-wrap items-center gap-3 rounded-[14px] border px-3.5 py-2.5",
                  t ? "border-brand-700 bg-brand-50" : "border-line",
                )}
              >
                <span className="num w-14 shrink-0 text-[15px] font-bold">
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
          món · khách hàng được sao sang đơn mới · món đã gửi bếp giữ nguyên trạng thái.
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
          mode === "table" && sentPicked && target && !order.tables.some((t) => t.id === target) ? (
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
