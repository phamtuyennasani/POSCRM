"use client";
import Image from "next/image";

import { useMemo, useState } from "react";
import { Ban, PackagePlus, Plus, ScanBarcode, Search, X } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { useProductSearch } from "./use-product-search";
import { cn } from "@/lib/cn";
import { ModeToggle } from "./floor-view";
import { usePos } from "./pos-app";
import { usePosPrefs } from "./prefs";
import type { CatalogProduct } from "./types";

// Ảnh món cần cookie của phiên đang bán. Gửi yêu cầu từ trình duyệt tới đúng chi nhánh.
export function ProductImage({
  product,
  compact = false,
}: {
  product: CatalogProduct;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (!product.hasImage || failed) return null;
  return (
    <Image
      src={`/api/menu/products/${product.id}/image`}
      unoptimized
      width={48}
      height={48}
      alt=""
      className={cn("shrink-0 rounded-lg object-cover", compact ? "size-9" : "size-12")}
      onError={() => setFailed(true)}
    />
  );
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
  const { catalog, tapProduct, order, menuSearchRef, setDialog } = usePos();
  const [prefs] = usePosPrefs();
  const [cat, setCat] = useState("all");
  const { q, setQ, matches, exact, scaleLabel, choose, startingPrice } = useProductSearch();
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
  let list = matches.filter(
    (p) => (cat !== "popular" || popular.has(p.id)) && (!inCat || inCat.has(p.categoryId)),
  );
  if (prefs.menuSort === "popular") {
    list = [...list].sort((a, b) => Number(popular.has(b.id)) - Number(popular.has(a.id)));
  }
  // Món hết xuống cuối để không bấm nhầm
  list = [...list].sort((a, b) => Number(a.soldOut) - Number(b.soldOut));

  const onEnter = () => {
    if (q.trim()) choose(exact ?? (!scaleLabel && list.length === 1 ? list[0] : undefined));
  };

  const inOrder = new Set(
    order?.items.filter((line) => line.status !== "CANCELLED").map((line) => line.productId),
  );
  const minW = { sm: 148, md: 180, lg: 220 }[prefs.tileSize];

  return (
    <div className="flex flex-col gap-4">
      {/* Ô tìm và nhóm món luôn hiện khi cuộn thực đơn */}
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 flex flex-col gap-3 bg-page px-4 pt-4 pb-1 lg:-top-5 lg:-mx-6 lg:-mt-5 lg:px-6 lg:pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <ModeToggle />
          <label className="flex h-12 min-w-[176px] flex-1 items-center gap-2 rounded-ctl border border-line-2 bg-white px-3 focus-within:border-brand-700">
            <Search size={17} className="text-subtle" />
            <input
              ref={menuSearchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                if (e.key === "Enter" && !e.repeat) onEnter();
                if (e.key === "Escape") setQ("");
              }}
              aria-label="Tìm món"
              aria-keyshortcuts={prefs.shortcuts.menu || undefined}
              placeholder="Tên món hoặc mã"
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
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
            ) : prefs.shortcuts.menu ? (
              <kbd className="rounded-[5px] bg-sunk px-1.5 text-xs text-subtle">
                {prefs.shortcuts.menu}
              </kbd>
            ) : null}
          </label>
          <button
            type="button"
            onClick={() => menuSearchRef.current?.focus()}
            title="Bấm rồi quét mã vạch trên chai, lon"
            className="flex h-12 items-center gap-2 rounded-ctl border border-line-2 bg-white px-4 text-sm font-semibold hover:bg-sunk"
          >
            <ScanBarcode size={18} /> Quét mã
          </button>
          <button
            type="button"
            onClick={() => setDialog({ kind: "sold-out" })}
            title="Báo hết món, bán lại món"
            aria-label="Hết món"
            className="flex h-12 items-center gap-2 rounded-ctl border border-line-2 bg-white px-3 text-sm font-semibold hover:bg-sunk"
          >
            <Ban size={17} /> <span className="xl:hidden 2xl:inline">Hết món</span>
          </button>
          <button
            type="button"
            onClick={() => setDialog({ kind: "custom-item" })}
            disabled={!order}
            title="Thêm món ngoài thực đơn"
            aria-label="Món ngoài thực đơn"
            className="flex h-12 items-center gap-2 rounded-ctl border border-line-2 bg-white px-3 text-sm font-semibold hover:bg-sunk disabled:opacity-50"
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
                "h-10 rounded-ctl border px-3 text-sm font-medium",
                cat === c.id
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-line bg-white hover:bg-sunk",
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minW}px), 1fr))` }}
      >
        {list.map((p) => {
          const tag = p.soldOut
            ? { text: "Hết món", cls: "bg-sunk-2 text-muted" }
            : p.kind === "COMBO"
              ? {
                  text: p.combo?.groups.length ? "Combo tự chọn" : "Combo",
                  cls: "bg-sunk text-muted",
                }
              : p.byWeight
                ? { text: "Theo cân", cls: "bg-sunk text-muted" }
                : p.variants.length
                  ? { text: "Chọn cỡ", cls: "bg-sunk text-muted" }
                  : popular.has(p.id)
                    ? { text: "Hay bán", cls: "bg-brand-50 text-brand-800" }
                    : null;
          const { price, listed } = startingPrice(p);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => tapProduct(p)}
              data-testid={`mon-${p.code}`}
              aria-disabled={p.soldOut}
              className={cn(
                "group flex min-w-0 flex-col rounded-card border border-line bg-white text-left shadow-xs transition-colors hover:border-brand-600 active:bg-brand-50",
                prefs.tileSize === "sm" ? "min-h-28 gap-2 p-3" : "min-h-32 gap-3 p-4",
                inOrder.has(p.id) && "border-brand-200 bg-brand-50",
                p.soldOut && "opacity-50 hover:border-line",
              )}
            >
              <span className="flex flex-wrap items-center gap-2">
                <ProductImage key={p.id} product={p} compact={prefs.tileSize === "sm"} />
                <span className="num mr-auto min-w-0 wrap-anywhere text-xs text-subtle">
                  {p.code}
                </span>
                {tag ? (
                  <span
                    className={cn(
                      "rounded-[7px] px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap",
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
                  prefs.tileSize === "lg" ? "text-base" : "text-sm",
                )}
              >
                {p.name}
              </span>
              <span className="mt-auto flex flex-wrap items-end justify-between gap-x-2">
                <span className="num text-base font-semibold whitespace-nowrap text-ink">
                  {formatMoney(price)}
                  {p.byWeight ? <span className="text-sm font-semibold"> /{p.unit}</span> : null}
                  {price !== listed ? (
                    <s className="ml-1.5 text-xs font-medium text-subtle" title="Giá niêm yết">
                      {formatMoney(listed)}
                    </s>
                  ) : null}
                </span>
                {!p.soldOut && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-7 place-items-center rounded-lg text-brand-700 group-hover:bg-brand-700 group-hover:text-white",
                      inOrder.has(p.id) ? "bg-brand-100" : "bg-soft",
                    )}
                  >
                    <Plus size={16} />
                  </span>
                )}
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
