"use client";
import { apiFetch } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";

import { useMemo, useState } from "react";
import { Ban, PackagePlus, ScanBarcode, Search, X } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { initials, searchKey } from "@/lib/text";
import { cn } from "@/lib/cn";
import { ModeToggle } from "./floor-view";
import { usePos } from "./pos-app";
import { usePosPrefs } from "./prefs";
import type { CatalogProduct } from "./types";

// Màu ô chữ viết tắt của món, chọn theo mã để mỗi món luôn cùng một màu
const SWATCHES = [
  "bg-[#fdebe3] text-[#b2462a]",
  "bg-[#e6f1ec] text-brand-700",
  "bg-[#fbefd8] text-gold-900",
  "bg-info-50 text-info-700",
  "bg-qr-50 text-qr-700",
  "bg-[#fde7ee] text-[#a8325b]",
];
export function swatch(code: string) {
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SWATCHES[h % SWATCHES.length];
}

/** Món hay bán: bán từ 3 phần trở lên trong 14 ngày và nằm trong 8 món bán chạy nhất. */
function popularSet(products: CatalogProduct[]) {
  return new Set(
    [...products]
      .filter((p) => p.popularity >= 3)
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, 8)
      .map((p) => p.id),
  );
}

// Thực đơn ở thu ngân (1A.5.7, 1A.5.8): lọc nhóm, món hay bán lên đầu, món hết hiện mờ,
// tìm không dấu theo tên hoặc mã, máy quét mã vạch gõ mã rồi Enter là thêm món.
export function MenuView() {
  const { mutate, catalog, tapProduct, addItems, order, priceOf, menuSearchRef, setDialog } =
    usePos();
  const [prefs] = usePosPrefs();
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const popular = useMemo(() => popularSet(catalog.products), [catalog.products]);
  const top = catalog.categories.filter((c) => !c.parentId);
  const under = (rootId: string) => {
    const ids = new Set([rootId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of catalog.categories) {
        if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
          ids.add(c.id);
          grew = true;
        }
      }
    }
    return ids;
  };
  const inCat = cat === "all" || cat === "popular" ? null : under(cat);
  const key = searchKey(q);
  let list = catalog.products.filter(
    (p) =>
      (cat !== "popular" || popular.has(p.id)) &&
      (!inCat || inCat.has(p.categoryId)) &&
      (!key || key.split(" ").every((w) => p.searchKey.includes(w)) || p.barcode === q.trim()),
  );
  if (prefs.menuSort === "popular") {
    list = [...list].sort((a, b) => Number(popular.has(b.id)) - Number(popular.has(a.id)));
  }
  // Món hết xuống cuối để không bấm nhầm
  list = [...list].sort((a, b) => Number(a.soldOut) - Number(b.soldOut));

  const onEnter = () => {
    const code = q.trim();
    if (!code) return;
    const exact = catalog.products.find(
      (p) => p.barcode === code || p.code.toLowerCase() === code.toLowerCase(),
    );
    if (!exact && order && /^\d{13}$/.test(code)) {
      setQ("");
      void mutate(
        (o) =>
          apiFetch("/api/pos/scan", {
            body: { orderId: o.id, version: o.version, barcode: code },
            idempotencyKey: newKey("scan"),
          }),
        { ok: "Đã nhận tem cân" },
      );
      return;
    }
    const pick = exact ?? (list.length === 1 ? list[0] : null);
    if (!pick) return;
    setQ("");
    // Mã vạch của một cỡ món: thêm thẳng cỡ đó
    const variant = pick.variants.find(
      (v) => v.code && v.code.toLowerCase() === code.toLowerCase(),
    );
    if (variant && order && pick.modifierGroupIds.length === 0) {
      void addItems([{ productId: pick.id, variantId: variant.id, quantity: 1 }]);
      return;
    }
    tapProduct(pick);
  };

  const minW = { sm: 150, md: 180, lg: 220 }[prefs.tileSize];

  return (
    <div className="flex flex-col gap-4">
      {/* Ô tìm và nhóm món luôn hiện khi cuộn thực đơn */}
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 flex flex-col gap-3 bg-page px-4 pt-4 pb-1 lg:-top-5 lg:-mx-6 lg:-mt-5 lg:px-6 lg:pt-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <ModeToggle />
          <label className="flex h-12 min-w-[240px] flex-1 items-center gap-2 rounded-[12px] border border-line-2 bg-white px-3.5 focus-within:border-brand-700">
            <Search size={17} className="text-subtle" />
            <input
              ref={menuSearchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onEnter();
                if (e.key === "Escape") setQ("");
              }}
              placeholder="Tìm món, gõ không dấu hoặc mã món…"
              className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
              data-testid="tim-mon"
            />
            {q ? (
              <button
                type="button"
                aria-label="Xóa tìm"
                onClick={() => setQ("")}
                className="text-subtle"
              >
                <X size={16} />
              </button>
            ) : (
              <kbd className="rounded-[5px] bg-sunk px-1.5 text-[11px] text-subtle">F3</kbd>
            )}
          </label>
          <button
            type="button"
            onClick={() => menuSearchRef.current?.focus()}
            title="Bấm rồi quét mã vạch trên chai, lon"
            className="flex h-12 items-center gap-2 rounded-[12px] border border-line-2 bg-white px-4 text-[15px] font-semibold hover:bg-sunk"
          >
            <ScanBarcode size={18} /> Quét mã
          </button>
          <button
            type="button"
            onClick={() => setDialog({ kind: "sold-out" })}
            title="Báo hết món, bán lại món"
            aria-label="Hết món"
            className="flex h-12 items-center gap-2 rounded-[12px] border border-line-2 bg-white px-3.5 text-[15px] font-semibold hover:bg-sunk"
          >
            <Ban size={17} /> <span className="xl:hidden 2xl:inline">Hết món</span>
          </button>
          <button
            type="button"
            onClick={() => setDialog({ kind: "custom-item" })}
            disabled={!order}
            title="Thêm món ngoài thực đơn"
            aria-label="Món ngoài thực đơn"
            className="flex h-12 items-center gap-2 rounded-[12px] border border-line-2 bg-white px-3.5 text-[15px] font-semibold hover:bg-sunk disabled:opacity-50"
          >
            <PackagePlus size={17} /> <span className="xl:hidden 2xl:inline">Món khác</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "all", name: "Tất cả" },
            ...(popular.size ? [{ id: "popular", name: "Hay bán" }] : []),
            ...top,
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={cat === c.id}
              onClick={() => setCat(c.id)}
              className={cn(
                "h-11 rounded-full border px-4 text-[15px] font-semibold",
                cat === c.id
                  ? "border-brand-950 bg-brand-950 text-white"
                  : "border-line-2 bg-white hover:bg-sunk",
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${minW}px, 1fr))` }}
      >
        {list.map((p) => {
          const tag = p.soldOut
            ? { text: "Hết món", cls: "bg-sunk-2 text-muted" }
            : p.kind === "COMBO"
              ? {
                  text: p.combo?.groups.length ? "Combo tự chọn" : "Combo",
                  cls: "bg-gold-50 text-gold-900",
                }
              : p.byWeight
                ? { text: "Theo cân", cls: "bg-danger-50 text-danger-700" }
                : p.variants.length
                  ? { text: "Chọn cỡ", cls: "bg-gold-50 text-gold-900" }
                  : popular.has(p.id)
                    ? { text: "Hay bán", cls: "bg-gold-50 text-gold-900" }
                    : null;
          // Giá theo bảng giá của đơn đang mở (2.6.4); món nhiều cỡ lấy cỡ rẻ nhất
          const { price, listed } = p.variants.length
            ? p.variants.map((v) => priceOf(p, v.id)).reduce((a, b) => (b.price < a.price ? b : a))
            : priceOf(p);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => tapProduct(p)}
              data-testid={`mon-${p.code}`}
              aria-disabled={p.soldOut}
              className={cn(
                "flex flex-col rounded-[16px] border border-line bg-white text-left transition-colors hover:border-brand-600 active:bg-brand-50",
                prefs.tileSize === "sm" ? "gap-1.5 p-3" : "gap-2 p-3.5",
                p.soldOut && "opacity-50 hover:border-line",
              )}
            >
              <span className="flex items-start justify-between gap-2">
                <span
                  className={cn(
                    "flex shrink-0 items-center justify-center rounded-[11px] text-sm font-bold",
                    prefs.tileSize === "sm" ? "h-9 w-9" : "h-11 w-11",
                    swatch(p.code),
                  )}
                >
                  {initials(p.name)}
                </span>
                {tag ? (
                  <span
                    className={cn(
                      "rounded-[7px] px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
                      tag.cls,
                    )}
                  >
                    {tag.text}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  "leading-snug font-semibold",
                  prefs.tileSize === "lg" ? "text-base" : "text-[15px]",
                )}
              >
                {p.name}
              </span>
              <span className="mt-auto flex flex-wrap items-end justify-between gap-x-2">
                <span className="num text-[17px] font-bold whitespace-nowrap text-brand-700">
                  {formatMoney(price)}
                  {p.byWeight ? <span className="text-sm font-semibold"> /{p.unit}</span> : null}
                  {price !== listed ? (
                    <s className="ml-1.5 text-xs font-medium text-subtle" title="Giá niêm yết">
                      {formatMoney(listed)}
                    </s>
                  ) : null}
                </span>
                <span className="pb-0.5 text-[11px] whitespace-nowrap text-subtle">{p.code}</span>
              </span>
            </button>
          );
        })}
      </div>
      {list.length === 0 ? (
        <p className="py-10 text-center text-sm text-subtle">
          {catalog.products.length === 0
            ? "Thực đơn đang trống. Thêm món ở trang Quản lý → Thực đơn."
            : "Không tìm thấy món"}
        </p>
      ) : null}
    </div>
  );
}
