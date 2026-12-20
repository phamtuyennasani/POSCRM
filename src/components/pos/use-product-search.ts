"use client";

import { useMemo, useState } from "react";
import { apiFetch } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { searchKey } from "@/lib/text";
import { usePos } from "./pos-app";
import type { CatalogProduct } from "./types";

// Ô tìm nhanh và thực đơn cùng dùng danh mục, bảng giá và quy tắc quét mã của đơn.
export function useProductSearch() {
  const { catalog, order, tapProduct, addItems, mutate, priceOf } = usePos();
  const [q, setQ] = useState("");
  const code = q.trim();
  const lower = code.toLowerCase();
  const key = searchKey(code);
  const { matches, exact } = useMemo(() => {
    const products = catalog.products;
    if (!key) return { matches: products, exact: undefined };
    const words = key.split(" ");
    const exact =
      products.find((p) => p.barcode === code || p.code.toLowerCase() === lower) ??
      products.find((p) => p.variants.some((v) => v.code?.toLowerCase() === lower));
    const matches = products.filter(
      (p) =>
        p === exact || words.every((w) => p.searchKey.includes(w)) || p.barcode?.includes(code),
    );
    return { matches, exact };
  }, [catalog.products, code, lower, key]);

  const scaleLabel = !exact && /^\d{13}$/.test(code);
  function variantFor(p: CatalogProduct) {
    if (p !== exact || p.modifierGroupIds.length || p.kind !== "NORMAL") return;
    return p.variants.find((v) => v.code?.toLowerCase() === lower);
  }
  // Với món nhiều cỡ, hiển thị giá thấp nhất theo bảng giá của đơn.
  function startingPrice(p: CatalogProduct) {
    return p.variants.length
      ? p.variants.map((v) => priceOf(p, v.id)).reduce((a, b) => (b.price < a.price ? b : a))
      : priceOf(p);
  }
  function choose(p?: CatalogProduct) {
    if (!p) {
      if (scaleLabel && order) {
        setQ("");
        void mutate(
          (o) =>
            apiFetch("/api/pos/scan", {
              body: { orderId: o.id, version: o.version, barcode: code },
              idempotencyKey: newKey("scan"),
            }),
          { ok: "Đã nhận tem cân" },
        );
      }
      return;
    }
    setQ("");
    const variant = variantFor(p);
    if (variant && order && !p.soldOut) {
      void addItems([{ productId: p.id, variantId: variant.id, quantity: 1 }]);
    } else tapProduct(p);
  }
  return { q, setQ, key, matches, exact, scaleLabel, choose, startingPrice, variantFor };
}
