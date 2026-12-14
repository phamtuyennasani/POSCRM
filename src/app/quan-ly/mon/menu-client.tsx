"use client";

import { useMemo, useState } from "react";
import { Download, Search, Upload } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Empty, Notice } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Input, Select } from "@/components/ui/field";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ProductEditor } from "@/components/menu/product-editor";
import {
  categoryOptions,
  type CategoryRow,
  type Option,
  type ProductRow,
} from "@/components/menu/types";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { downloadFile } from "@/lib/client/image";
import { formatMoney } from "@/lib/format";
import { initials, matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { TAX_RATE_CODES, TAX_RATE_LABELS } from "@/modules/menu/labels";

type Status = "all" | "selling" | "stopped" | "soldout";

export function MenuClient(props: {
  categories: CategoryRow[];
  products: ProductRow[];
  stations: Option[];
  modifierGroups: Option[];
  noteGroups: Option[];
}) {
  const { categories, stations, modifierGroups, noteGroups } = props;
  const [products, setProducts] = useState(props.products);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState<Status>("all");
  const [editing, setEditing] = useState<string | null | undefined>(undefined); // undefined: đóng, null: thêm mới
  const [selected, setSelected] = useState<string[]>([]);

  const topCats = categories.filter((c) => !c.parentId);
  const inCat = useMemo(() => {
    if (cat === "all") return null;
    const set = new Set([cat]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of categories) {
        if (c.parentId && set.has(c.parentId) && !set.has(c.id)) {
          set.add(c.id);
          grew = true;
        }
      }
    }
    return set;
  }, [cat, categories]);

  const normal = products.filter((p) => p.kind !== "COMBO");
  const list = normal.filter(
    (p) =>
      (!inCat || inCat.has(p.categoryId)) &&
      (status === "all" ||
        (status === "selling" && p.active) ||
        (status === "stopped" && !p.active) ||
        (status === "soldout" && p.soldOut)) &&
      matchesSearch(`${p.name} ${p.code}`, q),
  );

  async function reload(keepId?: string) {
    try {
      const r = await apiFetch<{ products: ProductRow[] }>("/api/admin/menu/products");
      setProducts(r.products);
      setEditing(keepId ? keepId : undefined);
    } catch (e) {
      toast.error("Không tải lại được thực đơn", errorMessage(e));
    }
  }

  async function bulk(change: Record<string, unknown>) {
    try {
      const r = await apiFetch<{ count: number }>("/api/admin/menu/products/bulk", {
        body: { ids: selected, ...change },
      });
      toast.success(`Đã sửa ${r.count} món`);
      setSelected([]);
      await reload();
    } catch (e) {
      toast.error("Không sửa được", errorMessage(e));
    }
  }

  const soldOutCount = normal.filter((p) => p.soldOut).length;
  const defaultCat = cat !== "all" ? cat : (categories[0]?.id ?? "");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Thực đơn", "Món"]}
        title="Thực đơn"
        description={`${normal.length} món · ${categories.length} nhóm · ${stations.length} khu chế biến${soldOutCount ? ` · ${soldOutCount} món hết tạm thời` : ""}`}
        actions={
          <>
            <Link href="/quan-ly/nhap-thuc-don">
              <Button variant="outline">
                <Upload size={16} /> Nhập từ Excel
              </Button>
            </Link>
            <Button
              variant="outline"
              onClick={() =>
                downloadFile("/api/admin/menu/export", "thuc-don.xlsx").catch((e) =>
                  toast.error("Không xuất được", errorMessage(e)),
                )
              }
            >
              <Download size={16} /> Xuất Excel
            </Button>
            <Button
              variant="primary"
              disabled={categories.length === 0}
              onClick={() => setEditing(null)}
            >
              + Thêm món
            </Button>
          </>
        }
      />
      {categories.length === 0 ? (
        <Notice tone="gold">
          Chưa có nhóm món. Tạo nhóm ở trang{" "}
          <Link className="font-semibold underline" href="/quan-ly/nhom-mon">
            Nhóm món, ghi chú mẫu
          </Link>{" "}
          hoặc nhập cả thực đơn từ Excel.
        </Notice>
      ) : null}

      <div
        className={cn("grid gap-5", editing !== undefined && "xl:grid-cols-[minmax(0,1fr)_460px]")}
      >
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 px-5 pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full max-w-[280px]">
                <Search
                  size={16}
                  className="absolute top-1/2 left-3 -translate-y-1/2 text-subtle"
                />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Tìm tên món, mã món"
                  className="pl-9"
                />
              </div>
              <Pills<Status>
                value={status}
                onChange={setStatus}
                items={[
                  { value: "all", label: "Tất cả" },
                  { value: "selling", label: "Đang bán" },
                  { value: "stopped", label: "Ngừng bán" },
                  { value: "soldout", label: "Hết tạm thời", count: soldOutCount },
                ]}
              />
            </div>
            <Pills
              value={cat}
              onChange={setCat}
              items={[
                { value: "all", label: "Tất cả nhóm" },
                ...topCats.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          </div>
          {selected.length > 0 ? (
            <div className="mx-5 mt-3 flex flex-wrap items-center gap-2 rounded-[12px] bg-brand-950 px-4 py-2.5 text-sm text-white">
              <b>Đã chọn {selected.length} món</b>
              <Select
                className="h-9 w-auto text-[13px] text-ink"
                value=""
                onChange={(e) => e.target.value && void bulk({ categoryId: e.target.value })}
              >
                <option value="">Đổi nhóm…</option>
                {categoryOptions(categories).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
              <Select
                className="h-9 w-auto text-[13px] text-ink"
                value=""
                onChange={(e) => e.target.value && void bulk({ taxRate: e.target.value })}
              >
                <option value="">Đổi thuế suất…</option>
                {TAX_RATE_CODES.map((c) => (
                  <option key={c} value={c}>
                    {TAX_RATE_LABELS[c]}
                  </option>
                ))}
              </Select>
              <Select
                className="h-9 w-auto text-[13px] text-ink"
                value=""
                onChange={(e) =>
                  e.target.value &&
                  void bulk({ stationId: e.target.value === "group" ? null : e.target.value })
                }
              >
                <option value="">Đổi khu chế biến…</option>
                <option value="group">Theo nhóm món</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Button size="sm" variant="outline" onClick={() => void bulk({ active: false })}>
                Ngừng bán
              </Button>
              <Button size="sm" variant="outline" onClick={() => void bulk({ active: true })}>
                Mở bán
              </Button>
              <button
                className="ml-auto text-white/80 hover:text-white"
                onClick={() => setSelected([])}
              >
                Bỏ chọn
              </button>
            </div>
          ) : null}
          <div className="mt-3 overflow-x-auto px-5 pb-4">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                  <th className="w-8 py-2.5">
                    <Checkbox
                      checked={list.length > 0 && list.every((p) => selected.includes(p.id))}
                      onChange={(v) => setSelected(v ? list.map((p) => p.id) : [])}
                    />
                  </th>
                  <th className="font-semibold">Món</th>
                  <th className="font-semibold">Nhóm</th>
                  <th className="font-semibold">Khu chế biến</th>
                  <th className="text-right font-semibold">Giá bán</th>
                  <th className="pl-4 font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => setEditing(p.id)}
                    className={cn(
                      "cursor-pointer border-b border-line-soft last:border-0 hover:bg-soft",
                      editing === p.id && "bg-brand-50/60",
                    )}
                  >
                    <td className="py-2.5" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={selected.includes(p.id)}
                        onChange={(v) =>
                          setSelected(v ? [...selected, p.id] : selected.filter((x) => x !== p.id))
                        }
                      />
                    </td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-gold-50 text-xs font-bold text-gold-900">
                          {initials(p.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{p.name}</span>
                          <span className="block text-xs text-subtle">
                            {p.code} · {p.unit}
                            {p.variantCount ? ` · ${p.variantCount} cỡ` : ""} ·{" "}
                            {p.taxRate === "DEFAULT"
                              ? "VAT chung"
                              : `VAT ${TAX_RATE_LABELS[p.taxRate as keyof typeof TAX_RATE_LABELS]}`}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td>{p.categoryName}</td>
                    <td>{p.stationName ?? <span className="text-ghost">Chưa gán</span>}</td>
                    <td className="num text-right font-semibold">
                      {formatMoney(p.price)}
                      {p.byWeight ? <span className="font-normal text-subtle">/kg</span> : null}
                    </td>
                    <td className="pl-4">
                      {!p.active ? (
                        <Badge tone="gray">Ngừng bán</Badge>
                      ) : p.soldOut ? (
                        <Badge tone="amber">Hết tạm thời</Badge>
                      ) : (
                        <Badge tone="green">Đang bán</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 ? <Empty title="Không có món phù hợp" /> : null}
          </div>
        </Card>

        {editing !== undefined ? (
          <div className="xl:sticky xl:top-5 xl:self-start">
            <ProductEditor
              key={editing ?? "new"}
              productId={editing}
              kind="NORMAL"
              categories={categories}
              stations={stations}
              modifierGroups={modifierGroups}
              noteGroups={noteGroups}
              products={products}
              defaultCategoryId={defaultCat}
              onSaved={(id) => void reload(id || undefined)}
              onClose={() => setEditing(undefined)}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
