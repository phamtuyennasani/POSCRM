"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, CornerDownLeft, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { ProductImage } from "./menu-view";
import { useOrderTitle, usePos } from "./pos-app";
import { useProductSearch } from "./use-product-search";

export function QuickProductSearch() {
  const { menuSearchRef, shortcuts, order, dialog, priceOf } = usePos();
  const title = useOrderTitle();
  const { q, setQ, key, matches, exact, scaleLabel, choose, startingPrice, variantFor } =
    useProductSearch();
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const open = focused && !!key && !dialog;
  // Mã chính xác đứng đầu. Không tự thay món vừa hết bằng món khác khi nhấn Enter.
  const rank = (p: (typeof matches)[number]) =>
    p === exact ? 0 : p.soldOut ? 3 : p.searchKey.startsWith(key) ? 1 : 2;
  const rows = open && !scaleLabel ? [...matches].sort((a, b) => rank(a) - rank(b)) : [];
  const active = order ? (highlight ? rows.find((p) => p.id === highlight) : rows[0]) : undefined;
  const optionId = (id: string) => listId + "-" + id;
  function change(value: string) {
    setQ(value);
    setHighlight(undefined);
    if (list.current) list.current.scrollTop = 0;
  }
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (
      e.nativeEvent.isComposing ||
      e.nativeEvent.keyCode === 229 ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey
    )
      return;
    if (e.key === "Escape") {
      e.preventDefault();
      change("");
      return;
    }
    if (!open || !order) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat && !active?.soldOut) choose(active);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const available = rows.filter((p) => !p.soldOut);
    if (!available.length) return;
    const index = available.findIndex((p) => p.id === active?.id);
    const next =
      e.key === "ArrowDown"
        ? (index + 1) % available.length
        : index <= 0
          ? available.length - 1
          : index - 1;
    const id = available[next].id;
    setHighlight(id);
    document.getElementById(optionId(id))?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className="pos-quick-find relative hidden h-10 min-w-[142px] max-w-[360px] grow-[0.5] basis-[142px] xl:block">
      <label className="flex h-full cursor-text items-center gap-2 rounded-ctl border border-line bg-soft px-3 text-sm text-subtle hover:border-line-strong focus-within:border-brand-700 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-100">
        <Search size={16} />
        <input
          ref={menuSearchRef}
          type="text"
          role="combobox"
          aria-label="Tìm món"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={
            open && active && !active.soldOut ? optionId(active.id) : undefined
          }
          aria-keyshortcuts={shortcuts.menu || undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Tìm món"
          data-testid="tim-mon"
          value={q}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-subtle"
        />
        {q ? (
          <button
            type="button"
            aria-label="Xóa tìm món"
            tabIndex={-1}
            className="-mr-2 grid size-8 place-items-center rounded-lg hover:bg-sunk hover:text-ink"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              change("");
              menuSearchRef.current?.focus();
            }}
          >
            <X size={16} />
          </button>
        ) : (
          shortcuts.menu && (
            <kbd className="rounded border border-line bg-white px-1 text-xs text-muted">
              {shortcuts.menu}
            </kbd>
          )
        )}
      </label>
      {open && (
        <div
          className="absolute top-full left-0 z-50 mt-2 w-[396px] overflow-hidden rounded-card border border-line bg-white text-ink shadow-lg"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="flex items-center justify-between gap-3 border-b border-line bg-soft px-3.5 py-2.5 text-xs">
            {order ? (
              <>
                <span className="truncate font-semibold text-brand-800">{title || order.code}</span>
                {rows.length > 0 && (
                  <span className="flex shrink-0 items-center gap-1 text-subtle" aria-hidden="true">
                    <ArrowUp size={13} />
                    <ArrowDown size={13} /> Chọn <CornerDownLeft size={13} className="ml-2" /> Thêm
                  </span>
                )}
              </>
            ) : (
              <span className="font-medium text-ink-2">
                Chọn bàn hoặc mở đơn mang về để thêm món.
              </span>
            )}
          </div>
          <div
            ref={list}
            role="listbox"
            id={listId}
            aria-label="Kết quả tìm món"
            className="thin-scroll max-h-[min(55dvh,392px)] divide-y divide-line overflow-y-auto overscroll-contain"
          >
            {rows.map((p) => {
              const selected = active?.id === p.id && !p.soldOut;
              const variant = variantFor(p);
              const { price } = variant ? priceOf(p, variant.id) : startingPrice(p);
              const note =
                variant?.name ??
                (p.kind === "COMBO"
                  ? "Combo"
                  : p.variants.length
                    ? "Chọn cỡ"
                    : p.modifierGroupIds.length
                      ? "Tùy chọn"
                      : p.unit);
              const disabled = p.soldOut || !order;
              return (
                <div
                  key={p.id}
                  id={optionId(p.id)}
                  role="option"
                  aria-disabled={disabled}
                  aria-selected={selected}
                  onMouseMove={() => {
                    if (!disabled && !selected) setHighlight(p.id);
                  }}
                  onClick={() => {
                    if (!disabled) choose(p);
                  }}
                  className={cn(
                    "flex items-center gap-3 px-3.5 py-2.5 text-sm",
                    !disabled && "cursor-pointer",
                    selected && "bg-brand-50",
                    p.soldOut && "text-muted",
                  )}
                >
                  <ProductImage product={p} compact />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold leading-snug wrap-anywhere">{p.name}</div>
                    <div className="mt-0.5 truncate text-xs text-subtle">
                      {p.code}
                      {note && " · " + note}
                    </div>
                  </div>
                  {p.soldOut ? (
                    <span className="text-xs font-semibold text-danger-700">Hết món</span>
                  ) : (
                    <>
                      <span className="num shrink-0 font-semibold text-ink-2">
                        {!variant && p.variants.length > 0 && (
                          <span className="text-xs font-normal text-subtle">Từ </span>
                        )}
                        {formatMoney(price)}
                        {p.byWeight && "/" + p.unit}
                      </span>
                      {order && <Plus size={16} className="text-brand-700" />}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          {!rows.length && (
            <p role="status" className="px-4 py-5 text-center text-sm text-subtle">
              {scaleLabel
                ? order
                  ? "Nhấn Enter để đọc tem cân."
                  : "Chọn đơn trước khi quét tem cân."
                : "Không tìm thấy món"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
