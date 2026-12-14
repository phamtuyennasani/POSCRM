"use client";

import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Empty, Notice } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { ProductEditor } from "@/components/menu/product-editor";
import type { CategoryRow, Option, ProductRow } from "@/components/menu/types";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/cn";

// Combo cố định và combo tùy chọn (1A.1.8, 1A.1.9).
export function ComboClient(props: {
  categories: CategoryRow[];
  products: ProductRow[];
  stations: Option[];
  modifierGroups: Option[];
  noteGroups: Option[];
}) {
  const [products, setProducts] = useState(props.products);
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const combos = products.filter((p) => p.kind === "COMBO");

  async function reload(keepId?: string) {
    try {
      const r = await apiFetch<{ products: ProductRow[] }>("/api/admin/menu/products");
      setProducts(r.products);
      setEditing(keepId || undefined);
    } catch (e) {
      toast.error("Không tải lại được", errorMessage(e));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Thực đơn", "Combo"]}
        title="Combo"
        description="Combo cố định (món và số lượng sẵn) hoặc combo khách tự chọn món trong từng nhóm. Dòng combo mang giá, món con giá 0."
        actions={
          <Button
            variant="primary"
            disabled={props.categories.length === 0}
            onClick={() => setEditing(null)}
          >
            + Thêm combo
          </Button>
        }
      />
      {props.products.filter((p) => p.kind !== "COMBO").length === 0 ? (
        <Notice tone="gold">Cần có món thường trước khi tạo combo.</Notice>
      ) : null}
      <div
        className={cn("grid gap-5", editing !== undefined && "xl:grid-cols-[minmax(0,1fr)_520px]")}
      >
        <Card className="p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {combos.map((c) => (
              <button
                key={c.id}
                onClick={() => setEditing(c.id)}
                className={cn(
                  "flex flex-col gap-1 rounded-[14px] border p-4 text-left hover:bg-soft",
                  editing === c.id ? "border-brand-700 bg-brand-50/60" : "border-line",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{c.name}</span>
                  {!c.active ? (
                    <Badge tone="gray">Ngừng bán</Badge>
                  ) : c.soldOut ? (
                    <Badge tone="amber">Hết</Badge>
                  ) : null}
                </div>
                <span className="text-xs text-subtle">
                  {c.code} · {c.categoryName}
                </span>
                <span className="num mt-1 text-lg font-bold">{formatMoney(c.price)}</span>
              </button>
            ))}
          </div>
          {combos.length === 0 ? <Empty title="Chưa có combo nào" /> : null}
        </Card>
        {editing !== undefined ? (
          <div className="xl:sticky xl:top-5 xl:self-start">
            <ProductEditor
              key={editing ?? "new"}
              productId={editing}
              kind="COMBO"
              categories={props.categories}
              stations={props.stations}
              modifierGroups={props.modifierGroups}
              noteGroups={props.noteGroups}
              products={products}
              defaultCategoryId={props.categories[0]?.id ?? ""}
              onSaved={(id) => void reload(id)}
              onClose={() => setEditing(undefined)}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
