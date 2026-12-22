"use client";

import { useMemo, useState } from "react";
import { Delete, Minus, Plus, Scale, Star } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { useApproval } from "@/components/auth/approval";
import { toast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api";
import { formatMoney, formatQty } from "@/lib/format";
import { cn } from "@/lib/cn";
import { P } from "@/modules/auth/permissions";
import { ProductImage } from "./menu-view";
import { useOrderTitle, usePos } from "./pos-app";
import type { CatalogProduct, OrderLine } from "./types";

function Stepper({
  value,
  onChange,
  min = 0,
  max = 99,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <div className="flex h-10 items-center rounded-[11px] border border-line-2 bg-white">
      <button
        type="button"
        aria-label="Bớt"
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className="flex h-full w-10 items-center justify-center disabled:text-ghost"
      >
        <Minus size={15} />
      </button>
      <span className="num w-7 text-center text-[17px] font-bold">{value}</span>
      <button
        type="button"
        aria-label="Thêm"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        className="flex h-full w-10 items-center justify-center disabled:text-ghost"
      >
        <Plus size={15} />
      </button>
    </div>
  );
}

function ruleText(min: number, max: number) {
  if (min > 0 && min === max) return { text: `Bắt buộc chọn ${min}`, red: true };
  if (min > 0)
    return { text: `Bắt buộc chọn ${min}${max ? ` đến ${max}` : " trở lên"}`, red: true };
  if (max > 0) return { text: `Chọn tối đa ${max}`, red: false };
  return { text: "Chọn nhiều · không bắt buộc", red: false };
}

// Hộp chọn cỡ, topping, ghi chú (1A.5.10). Sửa dòng chưa gửi: chỉ đổi ghi chú, dấu thì sửa tại chỗ;
// đổi cỡ hay topping thì thay dòng cũ bằng dòng mới.
export function OptionsDialog({
  product: p,
  edit,
  onClose,
}: {
  product: CatalogProduct;
  edit?: OrderLine;
  onClose: () => void;
}) {
  const { catalog, addItems, patchItem, removeItem, priceOf } = usePos();
  const title = useOrderTitle();
  const groups = p.modifierGroupIds
    .map((id) => catalog.modifierGroups.find((g) => g.id === id))
    .filter((g): g is NonNullable<typeof g> => !!g);
  const notes = [
    ...new Set(
      catalog.noteGroups.filter((g) => p.noteGroupIds.includes(g.id)).flatMap((g) => g.notes),
    ),
  ];
  const editNotes = edit?.note ? edit.note.split(/,\s*/).filter(Boolean) : [];
  const [variantId, setVariantId] = useState<string | null>(
    edit?.variantId ?? (p.variants.length === 1 ? p.variants[0].id : null),
  );
  const [mods, setMods] = useState<Record<string, number>>(
    Object.fromEntries(
      (edit?.modifiers ?? []).filter((m) => m.modifierId).map((m) => [m.modifierId!, m.quantity]),
    ),
  );
  const [picked, setPicked] = useState<string[]>(editNotes.filter((n) => notes.includes(n)));
  const [free, setFree] = useState(editNotes.filter((n) => !notes.includes(n)).join(", "));
  const [priority, setPriority] = useState(edit?.priority ?? false);
  const [takeaway, setTakeaway] = useState(edit?.takeaway ?? false);
  const [qty, setQty] = useState(edit ? Math.max(1, Math.round(edit.quantity)) : 1);
  const [busy, setBusy] = useState(false);
  const station = catalog.stations.find((s) => s.id === p.stationId)?.name;

  const countIn = (g: (typeof groups)[number]) =>
    g.modifiers.reduce((s, m) => s + (mods[m.id] ? (g.allowQuantity ? mods[m.id] : 1) : 0), 0);
  const missing = [
    ...(p.variants.length && !variantId ? ["cỡ món"] : []),
    ...groups.filter((g) => countIn(g) < g.minSelect).map((g) => g.name.toLowerCase()),
  ];
  const unit =
    priceOf(p, variantId).price +
    groups.reduce(
      (s, g) => s + g.modifiers.reduce((x, m) => x + (mods[m.id] ? m.price * mods[m.id] : 0), 0),
      0,
    );
  const note =
    [
      ...picked,
      ...free
        .split(/,\s*/)
        .map((x) => x.trim())
        .filter(Boolean),
    ].join(", ") || null;

  const toggle = (g: (typeof groups)[number], id: string) => {
    setMods((cur) => {
      const next = { ...cur };
      if (next[id]) {
        delete next[id];
        return next;
      }
      if (g.maxSelect === 1) g.modifiers.forEach((m) => delete next[m.id]);
      else if (g.maxSelect > 0 && countIn(g) >= g.maxSelect) {
        toast.info(`"${g.name}" chọn tối đa ${g.maxSelect}`);
        return cur;
      }
      next[id] = 1;
      return next;
    });
  };

  async function submit() {
    if (missing.length) return;
    setBusy(true);
    const modifiers = Object.entries(mods)
      .filter(([, q]) => q > 0)
      .map(([modifierId, quantity]) => ({ modifierId, quantity }));
    let ok: boolean;
    const sameOptions =
      edit &&
      (edit.variantId ?? null) === variantId &&
      JSON.stringify(modifiers.map((m) => [m.modifierId, m.quantity]).sort()) ===
        JSON.stringify(edit.modifiers.map((m) => [m.modifierId, m.quantity]).sort());
    if (edit && sameOptions) {
      ok = await patchItem(edit, {
        note,
        priority,
        takeaway,
        quantity: p.byWeight ? undefined : qty,
      });
    } else {
      ok = await addItems([
        {
          productId: p.id,
          variantId,
          quantity: p.byWeight && edit ? edit.quantity : qty,
          modifiers,
          note,
          priority,
          takeaway,
        },
      ]);
      if (ok && edit) await removeItem(edit);
    }
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="flex items-center gap-3">
          <ProductImage key={p.id} product={p} />
          <span>
            <span className="block text-[20px]">{p.name}</span>
            <span className="block text-[13px] font-normal text-subtle">
              {[p.code, station ? `về ${station}` : null, `thêm vào ${title}`]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </span>
      }
      footer={
        <>
          {!p.byWeight ? (
            <div className="mr-auto">
              <Stepper value={qty} onChange={setQty} min={1} max={999} />
            </div>
          ) : (
            <span className="mr-auto text-sm text-subtle">
              Món theo cân: nhập số cân sau khi bếp cân
            </span>
          )}
          <Button size="lg" onClick={onClose}>
            Hủy
          </Button>
          <Button
            size="lg"
            variant="primary"
            disabled={missing.length > 0}
            loading={busy}
            onClick={() => void submit()}
            data-testid="them-vao-don"
          >
            {missing.length
              ? `Chưa chọn ${missing.join(", ")}`
              : `${edit ? "Lưu" : "Thêm vào đơn"} · ${formatMoney(unit * (p.byWeight ? 1 : qty))}đ${p.byWeight ? `/${p.unit}` : ""}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {p.variants.length ? (
          <section>
            <Head title="Cỡ món" rule={{ text: "Bắt buộc chọn 1", red: true }} />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2.5">
              {p.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={variantId === v.id}
                  onClick={() => setVariantId(v.id)}
                  className={cn(
                    "rounded-[14px] border px-4 py-3 text-left",
                    variantId === v.id
                      ? "border-2 border-brand-700 bg-brand-50 px-[15px] py-[11px]"
                      : "border-line-2 hover:bg-sunk",
                  )}
                >
                  <span className="block font-semibold">{v.name}</span>
                  <span className="num block text-[17px] font-bold text-brand-700">
                    {formatMoney(priceOf(p, v.id).price)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        {groups.map((g) => (
          <section key={g.id}>
            <Head title={g.name} rule={ruleText(g.minSelect, g.maxSelect)} />
            {g.allowQuantity ? (
              <div className="flex flex-col gap-2">
                {g.modifiers.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      "flex items-center gap-3 rounded-[12px] border px-4 py-2",
                      mods[m.id] ? "border-brand-200 bg-brand-50" : "border-line",
                    )}
                  >
                    <span className="flex-1 font-semibold">{m.name}</span>
                    <span className="num text-sm text-subtle">
                      {m.price ? `+${formatMoney(m.price)}` : "0đ"}
                    </span>
                    <Stepper
                      value={mods[m.id] ?? 0}
                      max={g.maxSelect ? g.maxSelect - countIn(g) + (mods[m.id] ?? 0) : 50}
                      onChange={(v) =>
                        setMods((cur) => {
                          const next = { ...cur };
                          if (v <= 0) delete next[m.id];
                          else next[m.id] = v;
                          return next;
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {g.modifiers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={!!mods[m.id]}
                    onClick={() => toggle(g, m.id)}
                    className={cn(
                      "h-11 rounded-full border px-4 text-[15px] font-semibold",
                      mods[m.id]
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-line-2 bg-white hover:bg-sunk",
                    )}
                  >
                    {m.name}
                    {m.price ? (
                      <span
                        className={cn("ml-1 text-sm", mods[m.id] ? "text-white/80" : "text-subtle")}
                      >
                        +{formatMoney(m.price)}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}
        <section>
          <Head title="Ghi chú cho bếp" />
          {notes.length ? (
            <div className="mb-2 flex flex-wrap gap-2">
              {notes.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={picked.includes(n)}
                  onClick={() =>
                    setPicked((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]))
                  }
                  className={cn(
                    "h-10 rounded-full border px-3.5 text-sm font-semibold",
                    picked.includes(n)
                      ? "border-brand-700 bg-brand-50 text-brand-700"
                      : "border-line-2 bg-white hover:bg-sunk",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          ) : null}
          <Input
            value={free}
            onChange={(e) => setFree(e.target.value)}
            placeholder="Ghi chú khác…"
            maxLength={200}
          />
        </section>
        <div className="grid grid-cols-2 gap-2.5">
          <ToggleCard
            on={priority}
            onClick={() => setPriority((v) => !v)}
            icon={
              <Star size={18} className="text-gold-600" fill={priority ? "currentColor" : "none"} />
            }
            title="Món ưu tiên"
            text="Bếp làm trước, phiếu có dấu ưu tiên"
          />
          <ToggleCard
            on={takeaway}
            onClick={() => setTakeaway((v) => !v)}
            icon={<span className="check-mark" aria-hidden />}
            title="Mang về"
            text="Món này đóng gói riêng"
          />
        </div>
      </div>
    </Dialog>
  );
}

function Head({ title, rule }: { title: string; rule?: { text: string; red: boolean } }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h3 className="text-[15px] font-bold">{title}</h3>
      {rule ? (
        <span
          className={cn("text-[13px]", rule.red ? "font-semibold text-danger-700" : "text-subtle")}
        >
          {rule.text}
        </span>
      ) : null}
    </div>
  );
}

function ToggleCard({
  on,
  onClick,
  icon,
  title,
  text,
}: {
  on: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-[14px] border px-4 py-3 text-left",
        on ? "border-brand-700 bg-brand-50" : "border-line-2 hover:bg-sunk",
      )}
    >
      {icon}
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="block text-xs text-subtle">{text}</span>
      </span>
    </button>
  );
}

// Combo khách tự chọn (1A.5.10): chọn đủ từng nhóm, dòng con giá 0 đi về đúng khu chế biến.
export function ComboDialog({
  product: p,
  onClose,
}: {
  product: CatalogProduct;
  onClose: () => void;
}) {
  const { catalog, addItems, priceOf } = usePos();
  const title = useOrderTitle();
  const combo = p.combo!;
  const { price } = priceOf(p);
  const [picks, setPicks] = useState<Record<string, Record<string, number>>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const keyOf = (it: { productId: string; variantId: string | null }) =>
    `${it.productId}|${it.variantId ?? ""}`;
  const countOf = (gid: string) => Object.values(picks[gid] ?? {}).reduce((s, n) => s + n, 0);
  const stationName = (id: string | null) => catalog.stations.find((s) => s.id === id)?.name;
  const set = (gid: string, k: string, n: number, single: boolean) =>
    setPicks((cur) => ({
      ...cur,
      [gid]: single ? (n ? { [k]: 1 } : {}) : { ...(cur[gid] ?? {}), [k]: n },
    }));

  const chosen = combo.groups.flatMap((g) =>
    g.items.flatMap((it) => {
      const n = picks[g.id]?.[keyOf(it)] ?? 0;
      return n ? [{ ...it, n }] : [];
    }),
  );
  const extra = chosen.reduce((s, c) => s + c.extraPrice * c.n, 0);
  const missing = combo.groups
    .filter((g) => countOf(g.id) < g.minSelect)
    .map((g) => `${g.minSelect - countOf(g.id)} ${g.name.toLowerCase()}`);

  async function submit() {
    setBusy(true);
    const ok = await addItems([
      {
        productId: p.id,
        quantity: 1,
        note: note.trim() || null,
        comboSelections: combo.groups.map((g) => ({
          groupId: g.id,
          items: g.items.flatMap((it) =>
            Array.from({ length: picks[g.id]?.[keyOf(it)] ?? 0 }, () => ({
              productId: it.productId,
              variantId: it.variantId,
            })),
          ),
        })),
      },
    ]);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="full"
      title={`${p.name} · ${formatMoney(price)}`}
      description={`Combo tự chọn · chọn đủ từng nhóm rồi thêm vào ${title}`}
      footer={
        <>
          <Button onClick={onClose}>Hủy</Button>
          <Button
            size="xl"
            variant="primary"
            disabled={missing.length > 0}
            loading={busy}
            onClick={() => void submit()}
            data-testid="them-combo"
          >
            {missing.length ? "Chưa đủ món" : "Thêm vào đơn"}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-5">
          {combo.groups.map((g) => {
            const n = countOf(g.id);
            const single = g.maxSelect === 1;
            const done = n >= g.minSelect;
            return (
              <section key={g.id}>
                <div className="mb-2 flex items-center gap-2">
                  <h3 className="text-[16px] font-bold">
                    {g.minSelect === g.maxSelect
                      ? `Chọn ${g.maxSelect}`
                      : `Chọn ${g.minSelect}–${g.maxSelect}`}{" "}
                    · {g.name}
                  </h3>
                  <span
                    className={cn(
                      "rounded-[7px] px-2 py-0.5 text-xs font-semibold",
                      done ? "bg-brand-100 text-brand-700" : "bg-danger-50 text-danger-700",
                    )}
                  >
                    Đã chọn {n}/{g.maxSelect}
                  </span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2.5">
                  {g.items.map((it) => {
                    const k = keyOf(it);
                    const c = picks[g.id]?.[k] ?? 0;
                    const st = stationName(it.stationId);
                    return (
                      <div
                        key={k}
                        // Nhóm chọn 1: chạm vào cả thẻ để chọn
                        onClick={
                          single && !it.soldOut ? () => set(g.id, k, c ? 0 : 1, true) : undefined
                        }
                        className={cn(
                          "flex min-h-[86px] flex-col gap-2 rounded-[14px] border p-3",
                          single && !it.soldOut && "cursor-pointer",
                          c ? "border-2 border-brand-700 bg-brand-50 p-[11px]" : "border-line-2",
                          it.soldOut && "opacity-50",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold">{it.name}</span>
                          {single ? (
                            <button
                              type="button"
                              disabled={it.soldOut}
                              aria-pressed={!!c}
                              aria-label={`Chọn ${it.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                set(g.id, k, c ? 0 : 1, true);
                              }}
                              className="flex size-8 shrink-0 items-center justify-center rounded-ctl"
                            >
                              <span className="check-mark" aria-hidden />
                            </button>
                          ) : null}
                        </div>
                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                          <span className="flex flex-wrap items-center gap-1.5 text-xs">
                            {st ? (
                              <span className="rounded-[6px] bg-danger-50 px-1.5 py-0.5 font-semibold whitespace-nowrap text-danger-700">
                                {st}
                              </span>
                            ) : null}
                            {it.extraPrice ? (
                              <span className="font-semibold text-gold-900">
                                +{formatMoney(it.extraPrice)}
                              </span>
                            ) : null}
                            {it.soldOut ? (
                              <span className="font-semibold text-muted">Hết</span>
                            ) : null}
                          </span>
                          {!single ? (
                            <Stepper
                              value={c}
                              min={0}
                              max={it.soldOut ? 0 : c + Math.max(0, g.maxSelect - n)}
                              onChange={(v) => set(g.id, k, v, false)}
                            />
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ghi chú cho bếp (nếu có)…"
            maxLength={200}
          />
        </div>
        <aside className="flex h-fit flex-col gap-3 rounded-[16px] bg-sunk p-4 lg:sticky lg:top-0">
          <h3 className="font-bold">Món con sẽ vào đơn</h3>
          <p className="text-xs text-subtle">Giá 0đ · mỗi món về đúng khu chế biến</p>
          <ul className="flex flex-col gap-1.5 text-sm">
            {[...combo.items.map((i) => ({ ...i, n: i.quantity })), ...chosen].map((c, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="num w-8 text-subtle">{formatQty(Math.round(c.n * 1000))} ×</span>
                <span className="flex-1">{c.name}</span>
                {stationName(c.stationId) ? (
                  <span className="rounded-[6px] bg-white px-1.5 py-0.5 text-[11px] font-semibold text-muted">
                    {stationName(c.stationId)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-1 border-t border-line pt-3 text-sm">
            <div className="flex justify-between">
              <span>Giá combo</span>
              <span className="num">{formatMoney(price)}</span>
            </div>
            <div className="flex justify-between">
              <span>Phụ thu món nâng cấp</span>
              <span className="num">{formatMoney(extra)}</span>
            </div>
            <div className="mt-1 flex items-end justify-between">
              <span className="font-bold">Tổng</span>
              <span className="num text-[24px] font-bold text-brand-700">
                {formatMoney(price + extra)}đ
              </span>
            </div>
          </div>
          {missing.length ? (
            <div className="rounded-[10px] bg-danger-50 px-3 py-2 text-sm font-semibold text-danger-700">
              Còn thiếu {missing.join(", ")}
            </div>
          ) : null}
        </aside>
      </div>
    </Dialog>
  );
}

// Bàn phím số: nhập cân thực tế (1A.4.7, 1A.5.11), số cân ước tính, hoặc nhập nhanh số lượng (1A.5.9)
export function NumberDialog({
  line,
  mode,
  onClose,
}: {
  line: OrderLine;
  mode: "weight" | "estimate" | "qty";
  onClose: () => void;
}) {
  const { mutate, patchItem, removeItem, me } = usePos();
  const withApproval = useApproval();
  const title = useOrderTitle();
  const initial =
    mode === "weight" ? "" : formatQty(Math.round(line.quantity * 1000)).replace(/\./g, "");
  const [text, setText] = useState(initial);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const value = useMemo(() => {
    const n = Number(text.replace(",", "."));
    return text && Number.isFinite(n) ? n : 0;
  }, [text]);
  // Món đã gửi bếp, đã cân: sửa nhẹ hơn là bớt tiền của khách nên cần lý do và quyền hủy món
  const weighed = mode === "weight" && !line.pendingWeight;
  const lighter = weighed && line.status !== "DRAFT" && value > 0 && value < line.quantity;
  const unitPrice = line.unitPrice + line.modifierTotal;
  const amount = Math.round(unitPrice * value);
  const press = (k: string) =>
    setText((t) => {
      if (k === "del") return t.slice(0, -1);
      if (k === ",") return t.includes(",") ? t : (t || "0") + ",";
      const [, dec] = t.split(",");
      if (dec !== undefined && dec.length >= 3) return t;
      if (t.replace(",", "").length >= 7) return t;
      return t === "0" ? k : t + k;
    });

  async function save(v: number) {
    if (v <= 0 && mode !== "qty") return;
    setBusy(true);
    let ok: boolean;
    if (mode === "weight") {
      ok = !!(await mutate(
        (o) =>
          withApproval(
            { permission: P.VOID_DISCOUNT, what: "cân lại nhẹ hơn", userName: me.name },
            (approval) =>
              apiFetch(`/api/orders/${o.id}/items/${line.id}/weight`, {
                body: { weight: String(v), version: o.version, reason: reason.trim() || null },
                approval,
              }),
          ),
        { ok: "Đã lưu cân" },
      ));
    } else if (v <= 0) {
      ok = await removeItem(line);
    } else {
      ok = await patchItem(line, { quantity: String(v) });
    }
    setBusy(false);
    if (ok) onClose();
  }

  const heading =
    mode === "weight" ? "Nhập cân thực tế" : mode === "estimate" ? "Số cân ước tính" : "Số lượng";
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={
        <span className="flex items-center gap-3">
          {mode !== "qty" ? (
            <span className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-danger-50 text-danger-700">
              <Scale size={20} />
            </span>
          ) : null}
          <span>
            <span className="block text-[20px]">{heading}</span>
            <span className="block text-[13px] font-normal text-subtle">
              {line.name} · {title}
              {line.sentAt
                ? ` · ${line.manualServe ? "đã chốt" : "đã gửi bếp"} ${new Date(line.sentAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`
                : ""}
            </span>
          </span>
        </span>
      }
      footer={
        <>
          <Button size="xl" onClick={onClose}>
            Hủy
          </Button>
          <Button
            size="xl"
            variant={mode === "qty" && value <= 0 ? "danger-solid" : "primary"}
            className="min-w-28"
            loading={busy}
            disabled={(mode !== "qty" && value <= 0) || (lighter && !reason.trim())}
            onClick={() => void save(value)}
            data-testid="luu-so"
          >
            {mode === "weight"
              ? `Lưu cân · ${formatMoney(amount)}đ`
              : mode === "qty" && value <= 0
                ? "Bỏ món"
                : "Lưu"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-end justify-between rounded-[16px] border-2 border-brand-700 px-4 py-3">
          <div>
            <div className="text-[13px] text-subtle">{mode === "qty" ? "Số lượng" : "Số cân"}</div>
            <div className="num text-[44px] leading-none font-bold" data-testid="so-nhap">
              {text || "0"} <span className="text-xl font-semibold text-subtle">{line.unit}</span>
            </div>
          </div>
          {mode === "weight" ? (
            <div className="text-right text-[13px] text-subtle">
              {weighed ? "Đã cân" : "Ước tính lúc gọi"}
              <div className="num text-lg font-semibold text-ink">
                {formatQty(Math.round(line.quantity * 1000))} {line.unit}
              </div>
            </div>
          ) : null}
        </div>
        {mode !== "qty" || line.byWeight ? (
          <div className="flex items-center justify-between rounded-[12px] bg-sunk px-4 py-3 text-[15px]">
            <span className="num text-subtle">
              {formatMoney(unitPrice)} đ/{line.unit} × {text || "0"} {line.unit}
            </span>
            <span className="num text-lg font-bold text-brand-700">{formatMoney(amount)}đ</span>
          </div>
        ) : null}
        <div className="grid grid-cols-3 gap-2">
          {["7", "8", "9", "4", "5", "6", "1", "2", "3", ",", "0", "del"].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => press(k)}
              aria-label={k === "del" ? "Xóa một số" : k}
              disabled={k === "," && mode === "qty" && !line.byWeight}
              className="num flex h-14 items-center justify-center rounded-[12px] border border-line-2 bg-white text-2xl font-semibold hover:bg-sunk active:bg-sunk-2 disabled:opacity-40"
            >
              {k === "del" ? <Delete size={22} /> : k}
            </button>
          ))}
        </div>
        {lighter ? (
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Lý do cân lại nhẹ hơn, bắt buộc"
            aria-label="Lý do cân lại nhẹ hơn"
            maxLength={255}
          />
        ) : null}
        {mode === "weight" && !weighed ? (
          <>
            <button
              type="button"
              onClick={() => void save(line.quantity)}
              className="h-12 rounded-[12px] border border-dashed border-line-strong text-[15px] font-semibold hover:bg-sunk"
            >
              Dùng số ước tính {formatQty(Math.round(line.quantity * 1000))} {line.unit}
            </button>
            <p className="text-xs text-subtle">
              Lưu xong, dòng hết trạng thái &ldquo;chờ cân&rdquo; và đơn thanh toán được.
            </p>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
