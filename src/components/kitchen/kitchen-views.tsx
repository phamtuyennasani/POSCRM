"use client";

import { useState } from "react";
import { Check, Printer } from "lucide-react";
import { ServeButton } from "@/components/ui/serve-button";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { toast } from "@/components/ui/toast";
import { clockText, qtyText, waitLevel, type KitchenItem } from "@/modules/kitchen/shared";
import {
  itemGroups,
  priorityRows,
  readyGroups,
  tableCards,
  waitSeconds,
  type TableCard,
} from "@/modules/kitchen/view";
import { useKitchen } from "./context";

// Ba cách xem và cột "Chờ mang ra" của màn bếp (2.3.1–2.3.3, 2.3.7).

export const LEVEL_CLS = {
  ok: "bg-brand-700 text-white",
  slow: "bg-warn-500 text-ink",
  late: "bg-danger-600 text-white",
} as const;

const LEVEL_TEXT = { ok: "Đúng giờ", slow: "Hơi lâu", late: "Quá lâu" } as const;

function useLevel(seconds: number) {
  const { prefs } = useKitchen();
  return waitLevel(seconds, prefs.yellow, prefs.red);
}

const num = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

/** "2" hoặc "1,35 kg"; món làm dở ghi thêm "(xong 1)" */
function qtyLabel(i: KitchenItem) {
  const base = i.byWeight ? qtyText(i) : num(i.quantity);
  return i.readyQty > 0 && i.pending > 0 && !i.byWeight
    ? `${base} (xong ${num(i.readyQty)})`
    : base;
}

function statusOf(i: KitchenItem): { text: string; cls: string } {
  if (i.pendingWeight) return { text: "Chờ cân", cls: "bg-danger-50 text-danger-700" };
  if (i.pending <= 0) return { text: "Xong", cls: "bg-brand-100 text-brand-700" };
  if (i.status === "PREPARING") return { text: "Đang làm", cls: "bg-warn-50 text-warn-900" };
  return { text: "Chờ", cls: "bg-sunk-2 text-muted" };
}

function Details({ i }: { i: KitchenItem }) {
  return (
    <>
      {i.parent ? <div className="text-xs text-subtle">thuộc {i.parent}</div> : null}
      {i.modifiers.length ? (
        <div className="text-sm text-ink-2">{i.modifiers.join(", ")}</div>
      ) : null}
      {i.note ? <div className="mt-0.5 text-sm font-bold text-[#9a3b12]">{i.note}</div> : null}
      {i.takeaway ? (
        <span className="mt-1 inline-block rounded-[6px] bg-info-50 px-1.5 text-xs font-semibold text-info-700">
          Mang về
        </span>
      ) : null}
    </>
  );
}

/** Ô nhập số cân thực tế ngay trên màn bếp (2.3.7, quyết định 59). */
export function WeightInput({ item }: { item: KitchenItem }) {
  const { weigh } = useKitchen();
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!value.trim()) return;
    setSaving(true);
    const ok = await weigh(item, value);
    setSaving(false);
    if (ok) setValue("");
  }
  return (
    <form
      className="mt-2 flex max-w-[20rem] gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input
        inputMode="decimal"
        aria-label={`Số cân thực tế của ${item.name}, ${item.unit}`}
        placeholder={`Số ${item.unit} thực tế`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="num h-10 min-w-0 flex-1 rounded-[10px] border-[1.5px] border-danger-700 bg-white px-3 text-base outline-none"
      />
      <button
        type="submit"
        disabled={saving || !value.trim()}
        className="h-10 shrink-0 rounded-[10px] bg-danger-700 px-4 text-sm font-bold text-white disabled:opacity-60"
      >
        Lưu cân
      </button>
    </form>
  );
}

/** Ô vuông đổi trạng thái: chờ → đang làm → xong; bấm món đã xong để sửa nhầm. */
function Toggle({ i }: { i: KitchenItem }) {
  const { act, busy } = useKitchen();
  const done = i.pending <= 0;
  const cooking = !done && i.status === "PREPARING";
  const label = done
    ? `${i.name}: đã xong, bấm để trả về đang làm`
    : cooking
      ? `${i.name}: đang làm, bấm để báo xong`
      : `${i.name}: đang chờ, bấm để bắt đầu làm`;
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={label}
      title={label}
      onClick={() => void act(done ? "undo" : cooking ? "ready" : "start", [i.id])}
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border-[1.5px] text-base font-bold",
        done
          ? "border-[#0e7a57] bg-brand-700 text-white"
          : cooking
            ? "border-warn-500 bg-warn-50 text-warn-900"
            : "border-line-strong bg-white text-muted",
      )}
    >
      {done ? <Check size={18} /> : cooking ? "•••" : ""}
    </button>
  );
}

function ItemRow({ i }: { i: KitchenItem }) {
  const { act, busy } = useKitchen();
  const st = statusOf(i);
  const done = i.pending <= 0;
  return (
    <div className="flex items-start gap-2.5 border-b border-line-soft py-3 last:border-0">
      <Toggle i={i} />
      <div className="min-w-0 flex-1">
        <div
          className={cn("text-base leading-snug font-semibold", done && "text-subtle line-through")}
        >
          <span className="num">{qtyLabel(i)}</span> {i.name}
          {i.priority ? (
            <span className="ml-1.5 rounded-[6px] bg-danger-50 px-1.5 align-middle text-xs font-bold text-danger-700 no-underline">
              Ưu tiên
            </span>
          ) : null}
        </div>
        <Details i={i} />
        {i.pendingWeight ? <WeightInput item={i} /> : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", st.cls)}>{st.text}</span>
        {!done && !i.byWeight && i.pending > 1 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act("ready", [i.id], 1)}
            className="h-10 rounded-ctl border border-brand-200 bg-brand-50 px-3 text-xs font-bold text-brand-700"
          >
            Xong 1 suất
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Clock({ seconds, big }: { seconds: number; big?: boolean }) {
  const level = useLevel(seconds);
  return (
    <span
      className={cn(
        "num flex shrink-0 items-center justify-center rounded-[12px] font-bold",
        big ? "h-12 min-w-[4.5rem] px-2 text-lg" : "h-9 px-2 text-base",
        LEVEL_CLS[level],
      )}
    >
      {clockText(seconds)}
    </span>
  );
}

function Card({ c }: { c: TableCard }) {
  const { prefs, fresh, act, busy, kitchenPrint } = useKitchen();
  const level = useLevel(c.oldest);
  const isFresh = c.sections.some((s) => s.ticketId && fresh.has(s.ticketId));
  const lastTicket = [...c.sections].reverse().find((s) => s.ticketId)?.ticketId ?? null;
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-card border bg-white shadow-lift",
        isFresh ? "border-gold-500" : "border-line-2",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-3 border-b border-dashed px-4 py-3",
          level === "ok"
            ? "border-line-strong"
            : level === "slow"
              ? "border-warn-500 bg-warn-50"
              : "border-danger-600 bg-danger-50",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className={cn("table-ticket text-xl", LEVEL_CLS[level])}>{c.where}</div>
          <div className="mt-1 text-xs font-medium text-subtle">
            {[
              c.guests ? `${c.guests} khách` : null,
              c.staff,
              c.orderClosed ? "Đã thu tiền" : null,
              c.sections.length > 1 ? `${c.sections.length} lần gửi` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div
          className={cn(
            "shrink-0 text-right",
            level === "ok" ? "text-ink" : level === "slow" ? "text-warn-900" : "text-danger-700",
          )}
        >
          <div className="num text-2xl leading-tight font-bold">{clockText(c.oldest)}</div>
          <div className="text-xs font-bold">{LEVEL_TEXT[level]}</div>
        </div>
      </div>
      <div className="flex flex-col px-4">
        {c.sections.map((s) => (
          <div key={s.key}>
            <div className="flex flex-wrap items-center gap-1.5 pt-3 pb-0.5 text-xs font-semibold text-subtle">
              <span>
                {c.orderIds.length > 1 ? `${s.orderCode} · ` : ""}Lần {s.batch} · gửi{" "}
                {formatTime(s.sentAt)}
              </span>
              {s.ticketId && fresh.has(s.ticketId) ? (
                <span className="rounded-md bg-warn-100 px-2 py-0.5 text-xs font-semibold text-warn-900">
                  Mới
                </span>
              ) : null}
              {prefs.remind && s.remindedAt ? (
                <span className="rounded-full bg-danger-50 px-2 py-0.5 text-xs font-bold text-danger-700">
                  Thu ngân nhắc lúc {formatTime(s.remindedAt)}
                </span>
              ) : null}
            </div>
            {s.items.map((i) => (
              <ItemRow key={i.id} i={i} />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-auto flex gap-2 px-4 pt-3 pb-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => void act("ready", c.pendingIds)}
          className="h-12 flex-1 rounded-ctl border border-brand-200 bg-brand-50 text-base font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-60"
        >
          {c.sections.length > 1 ? "Xong cả bàn" : "Xong cả phiếu"}
        </button>
        {kitchenPrint && lastTicket ? (
          <button
            type="button"
            aria-label={`In lại phiếu bếp lần gửi gần nhất của ${c.where}`}
            title="In lại phiếu bếp"
            onClick={async () => {
              try {
                await apiFetch(`/api/kitchen-tickets/${lastTicket}/reprint`, { body: {} });
                toast.success("Đã gửi lệnh in lại phiếu bếp");
              } catch (e) {
                toast.error("Không in lại được", errorMessage(e));
              }
            }}
            className="flex h-12 w-12 items-center justify-center rounded-[12px] border border-line-2 bg-white text-muted"
          >
            <Printer size={18} />
          </button>
        ) : null}
      </div>
    </article>
  );
}

export function TableView({ items }: { items: KitchenItem[] }) {
  const { nowMs } = useKitchen();
  const cards = tableCards(items, nowMs);
  if (!cards.length) return <Empty />;
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] items-start gap-4">
      {cards.map((c) => (
        <Card key={c.key} c={c} />
      ))}
    </div>
  );
}

export function PriorityView({ items }: { items: KitchenItem[] }) {
  const { nowMs, prefs, fresh, act, busy, stationName } = useKitchen();
  const rows = priorityRows(items, prefs.remind);
  if (!rows.length) return <Empty />;
  return (
    <div className="overflow-hidden rounded-[16px] border border-line-2 bg-white">
      <div className="flex items-center gap-3 border-b border-line-soft bg-soft px-4 py-3 text-xs font-semibold text-subtle">
        <span className="flex-1">
          Món chờ lâu nhất ở trên.{prefs.remind ? " Món thu ngân nhắc được đẩy lên đầu." : ""}
        </span>
        <span>{rows.length} món</span>
      </div>
      {rows.map((i) => {
        const sec = waitSeconds(i, nowMs);
        const cooking = i.status === "PREPARING";
        const isFresh = !!i.ticketId && fresh.has(i.ticketId);
        const reminded = prefs.remind && !!i.remindedAt;
        return (
          <div
            key={i.id}
            className={cn(
              "flex flex-wrap items-center gap-4 border-b border-line-soft px-4 py-3 last:border-0",
              reminded ? "bg-[#fffbfa]" : isFresh ? "bg-[#fffcf4]" : "bg-white",
            )}
          >
            <Clock seconds={sec} big />
            <div className="w-36 min-w-0 shrink-0">
              <div className="truncate text-base font-bold">{i.where}</div>
              <div className="truncate text-xs text-subtle">
                Lần {i.batch} · {formatTime(i.sentAt)} · {stationName(i.stationId)}
              </div>
            </div>
            <div className="min-w-[14rem] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-semibold">
                  <span className="num">{qtyLabel(i)}</span> {i.name}
                </span>
                {reminded ? (
                  <span className="rounded-full bg-danger-50 px-2 py-0.5 text-xs font-bold text-danger-700">
                    Thu ngân nhắc {formatTime(i.remindedAt!)}
                  </span>
                ) : null}
                {i.priority ? (
                  <span className="rounded-full bg-danger-50 px-2 py-0.5 text-xs font-bold text-danger-700">
                    Ưu tiên
                  </span>
                ) : null}
                {isFresh ? (
                  <span className="rounded-md bg-warn-100 px-2 py-0.5 text-xs font-semibold text-warn-900">
                    Mới
                  </span>
                ) : null}
              </div>
              <Details i={i} />
              {i.pendingWeight ? <WeightInput item={i} /> : null}
            </div>
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                disabled={busy || (cooking && i.readyQty > 0)}
                onClick={() => void act(cooking ? "wait" : "start", [i.id])}
                className={cn(
                  "h-12 rounded-[12px] border-[1.5px] px-4 text-sm font-bold",
                  cooking
                    ? "border-warn-500 bg-warn-50 text-warn-900"
                    : "border-line-2 bg-white text-ink",
                )}
              >
                {cooking ? "Đang làm" : "Bắt đầu"}
              </button>
              {!i.byWeight && i.pending > 1 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void act("ready", [i.id], 1)}
                  className="h-12 rounded-[12px] border border-brand-200 bg-brand-50 px-4 text-sm font-bold text-brand-700"
                >
                  Xong 1 suất
                </button>
              ) : null}
              {!i.pendingWeight ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void act("ready", [i.id])}
                  className="h-12 rounded-[12px] bg-brand-700 px-4 text-sm font-bold text-white hover:bg-brand-800"
                >
                  {!i.byWeight && i.pending > 1 ? "Xong hết" : "Xong"}
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ItemView({ items }: { items: KitchenItem[] }) {
  const { nowMs, prefs, act, busy } = useKitchen();
  const groups = itemGroups(items);
  if (!groups.length) return <Empty />;
  return (
    <div className="overflow-hidden rounded-[16px] border border-line-2 bg-white">
      {groups.map((g) => {
        const first = g.sources.find((s) => !s.pendingWeight);
        return (
          <div
            key={g.key}
            className="flex flex-wrap items-center gap-4 border-b border-line-soft px-4 py-3.5 last:border-0"
          >
            <span className="num flex h-13 w-16 shrink-0 items-center justify-center rounded-[12px] bg-brand-950 text-2xl font-bold text-white">
              {num(g.total)}
            </span>
            <div className="min-w-[14rem] flex-1">
              <div className="text-lg font-bold">{g.name}</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {g.sources.map((s) => {
                  const late = waitLevel(waitSeconds(s, nowMs), prefs.yellow, prefs.red) === "late";
                  const bits = [
                    s.where,
                    s.byWeight ? qtyText(s) : num(s.pending),
                    ...s.modifiers,
                    s.note,
                    s.pendingWeight ? "chờ cân" : null,
                  ].filter(Boolean);
                  return (
                    <span
                      key={s.id}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-sm font-semibold",
                        late ? "bg-danger-50 text-danger-700" : "bg-sunk text-ink-2",
                      )}
                    >
                      {bits.join(" · ")}
                    </span>
                  );
                })}
              </div>
            </div>
            {first && !first.byWeight ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act("ready", [first.id], 1)}
                className="h-12 rounded-[12px] border border-brand-200 bg-brand-50 px-4 text-base font-bold text-brand-700"
              >
                Xong 1 suất
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy || !first}
              onClick={() =>
                void act(
                  "ready",
                  g.sources.map((s) => s.id),
                )
              }
              className="h-12 rounded-[12px] bg-brand-700 px-4 text-base font-bold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              Xong hết
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Empty() {
  return (
    <p className="rounded-[16px] border border-dashed border-line-strong p-12 text-center text-base text-subtle">
      Không có món nào đang chờ làm.
    </p>
  );
}

/** Cột "Chờ mang ra" (2.3.1, 2.3.3) */
export function ReadyColumn({ items }: { items: KitchenItem[] }) {
  const { nowMs, act, busy } = useKitchen();
  const groups = readyGroups(items);
  return (
    <aside aria-label="Chờ mang ra" className="flex min-w-0 flex-[1_1_18rem] flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">Chờ mang ra</h2>
        <span className="text-xs text-subtle">Thu ngân thấy trạng thái ngay</span>
      </div>
      {groups.map((g) => {
        const mins = g.readyAt
          ? Math.max(0, Math.floor((nowMs - Date.parse(g.readyAt)) / 60000))
          : 0;
        return (
          <div
            key={g.where}
            className="flex flex-wrap items-center gap-2.5 rounded-card border border-line bg-white p-3"
          >
            <div className="min-w-28 flex-1 wrap-anywhere">
              <div className="text-base font-bold">{g.where}</div>
              <div className="text-sm text-muted">
                {g.items
                  .map((i) => `${i.byWeight ? qtyText(i) : num(i.toServe)} ${i.name}`)
                  .join(", ")}
              </div>
              <div className="text-xs text-subtle">
                {mins < 1 ? "Vừa xong" : `Xong ${mins} phút trước`}
              </div>
            </div>
            <ServeButton
              disabled={busy}
              onClick={() =>
                void act(
                  "serve",
                  g.items.map((i) => i.id),
                )
              }
            />
          </div>
        );
      })}
      {groups.length === 0 ? (
        <p className="rounded-[14px] border border-dashed border-line-strong p-6 text-center text-sm text-subtle">
          Chưa có món chờ mang ra.
        </p>
      ) : null}
      <div className="mt-1.5 rounded-[14px] border border-line bg-white px-4 py-3 text-sm leading-relaxed text-muted">
        Bấm ô vuông bên trái món để đổi trạng thái: Chờ → Đang làm → Xong. Bấm món đã xong để trả về
        đang làm nếu bấm nhầm. Món theo cân phải nhập số cân trước khi báo xong.
      </div>
    </aside>
  );
}
