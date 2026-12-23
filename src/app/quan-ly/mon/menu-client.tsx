"use client";

import { useMemo, useState } from "react";
import { Download, Upload } from "lucide-react";
import Link from "next/link";
import { BranchIn, BranchName, BranchPick } from "@/components/admin/branch-scope";
import { MoreRows } from "@/components/admin/more-rows";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Empty, Notice } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Select } from "@/components/ui/field";
import { Find } from "@/components/crm/common";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ProductEditor } from "@/components/menu/product-editor";
import {
  categoryOptions,
  type CategoryRow,
  type Option,
  type ProductRow,
} from "@/components/menu/types";
import { errorMessage } from "@/lib/client/api";
import {
  useBranchApi,
  useBranchDownload,
  useBranchLink,
  useBranchScope,
} from "@/lib/client/branch-scope";
import { formatMoney } from "@/lib/format";
import { initials, matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { TAX_RATE_CODES, TAX_RATE_LABELS } from "@/modules/menu/labels";

type Status = "all" | "selling" | "stopped" | "soldout";

/** Thực đơn của một chi nhánh. Nhóm món, khu chế biến, topping nơi nào chỉ gán được cho món nơi đó. */
interface BranchMenu {
  branchId: string;
  categories: CategoryRow[];
  products: ProductRow[];
  stations: Option[];
  modifierGroups: Option[];
  noteGroups: Option[];
}
type Row = ProductRow & { branchId: string };
const PAGE = 100;

export function MenuClient({ menus }: { menus: BranchMenu[] }) {
  const apiFetch = useBranchApi();
  const downloadFile = useBranchDownload();
  const link = useBranchLink();
  const { all, options, nameOf } = useBranchScope();
  // Đang xem nhiều chi nhánh trong một bảng: thêm cột Chi nhánh, nhóm món ghi kèm tên chi nhánh
  const merged = all && options.length > 1;
  const [products, setProducts] = useState<Row[]>(() =>
    menus.flatMap((m) => m.products.map((p) => ({ ...p, branchId: m.branchId }))),
  );
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState<Status>("all");
  const [editing, setEditing] = useState<{ branchId: string; id: string | null } | null>(null); // id null: thêm mới
  const [selected, setSelected] = useState<string[]>([]);
  const [shown, setShown] = useState(PAGE);

  const categories = useMemo(
    () => menus.flatMap((m) => m.categories.map((c) => ({ ...c, branchId: m.branchId }))),
    [menus],
  );
  const stationCount = menus.reduce((n, m) => n + m.stations.length, 0);
  // Xem gộp thì nhóm trùng tên ở các chi nhánh là một nút lọc
  const tops = useMemo(() => {
    const out = new Map<string, { key: string; name: string; ids: string[] }>();
    for (const c of categories) {
      if (c.parentId) continue;
      const key = merged ? c.name.trim().toLowerCase() : c.id;
      const top = out.get(key) ?? { key, name: c.name, ids: [] };
      top.ids.push(c.id);
      out.set(key, top);
    }
    return [...out.values()];
  }, [categories, merged]);
  const inCat = useMemo(() => {
    if (cat === "all") return null;
    const set = new Set(tops.find((t) => t.key === cat)?.ids);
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
  }, [cat, tops, categories]);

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

  // Thực đơn của nhiều chi nhánh dài, nên hiện dần; chọn tất cả là chọn các món đang hiện
  const visible = list.slice(0, shown);
  const selectedCount = visible.filter((p) => selected.includes(p.id)).length;
  const picked = products.filter((p) => selected.includes(p.id));
  const pickedBranches = [...new Set(picked.map((p) => p.branchId))];
  // Nhóm món và khu chế biến là của từng chi nhánh, nên chỉ đổi hàng loạt khi các món đã chọn cùng một nơi
  const pickedMenu =
    pickedBranches.length === 1 ? menus.find((m) => m.branchId === pickedBranches[0]) : undefined;
  const editMenu = editing ? menus.find((m) => m.branchId === editing.branchId) : undefined;

  async function reload() {
    try {
      const r = await apiFetch<{ products: Row[] }>("/api/admin/menu/products");
      setProducts(r.products);
    } catch (e) {
      toast.error("Không tải lại được thực đơn", errorMessage(e));
    }
  }

  async function bulk(change: Record<string, unknown>) {
    try {
      let count = 0;
      // Mỗi chi nhánh một lệnh: máy chủ chỉ sửa món của chi nhánh ghi trong lệnh
      for (const branch of pickedBranches) {
        const ids = picked.filter((p) => p.branchId === branch).map((p) => p.id);
        const r = await apiFetch<{ count: number }>("/api/admin/menu/products/bulk", {
          branch,
          body: { ids, ...change },
        });
        count += r.count;
      }
      toast.success(`Đã sửa ${count} món`);
      setSelected([]);
    } catch (e) {
      toast.error("Không sửa được", errorMessage(e));
    }
    await reload();
  }

  function add(branchId: string) {
    if (!menus.find((m) => m.branchId === branchId)?.categories.length) {
      toast.error(
        "Chưa thêm món được",
        `${nameOf(branchId) || "Chi nhánh này"} chưa có nhóm món. Tạo nhóm ở trang Nhóm món, ghi chú mẫu trước.`,
      );
      return;
    }
    setEditing({ branchId, id: null });
  }

  const soldOutCount = normal.filter((p) => p.soldOut).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Thực đơn", "Món"]}
        title="Thực đơn"
        description={`${merged ? `${menus.length} chi nhánh · ` : ""}${normal.length} món · ${categories.length} nhóm · ${stationCount} khu chế biến${soldOutCount ? ` · ${soldOutCount} món hết tạm thời` : ""}`}
        actions={
          <>
            <Link href={link("/quan-ly/nhap-thuc-don")}>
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
            <BranchPick variant="primary" disabled={categories.length === 0} onPick={add}>
              + Thêm món
            </BranchPick>
          </>
        }
      />
      {categories.length === 0 ? (
        <Notice tone="gold">
          Chưa có nhóm món. Tạo nhóm ở trang{" "}
          <Link className="font-semibold underline" href={link("/quan-ly/nhom-mon")}>
            Nhóm món, ghi chú mẫu
          </Link>{" "}
          hoặc nhập cả thực đơn từ Excel.
        </Notice>
      ) : null}
      <Card className="admin-list-panel">
        <div className="flex flex-col gap-3 p-4 sm:px-5">
          <div className="admin-filters">
            <Find q={q} set={setQ} hint="Tìm tên món, mã món" />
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
              ...tops.map((t) => ({ value: t.key, label: t.name })),
            ]}
          />
        </div>
        {selected.length > 0 ? (
          <div className="mx-4 mb-4 sm:mx-5 flex flex-wrap items-center gap-2 rounded-xl bg-brand-950 px-4 py-2.5 text-sm text-white">
            <b>Đã chọn {selected.length} món</b>
            {pickedMenu ? (
              <Select
                className="h-10 w-auto max-sm:w-full text-[13px] text-ink"
                value=""
                onChange={(e) => e.target.value && void bulk({ categoryId: e.target.value })}
              >
                <option value="">Đổi nhóm…</option>
                {categoryOptions(pickedMenu.categories).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            ) : null}
            <Select
              className="h-10 w-auto max-sm:w-full text-[13px] text-ink"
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
            {pickedMenu ? (
              <Select
                className="h-10 w-auto max-sm:w-full text-[13px] text-ink"
                value=""
                onChange={(e) =>
                  e.target.value &&
                  void bulk({ stationId: e.target.value === "group" ? null : e.target.value })
                }
              >
                <option value="">Đổi khu chế biến…</option>
                <option value="group">Theo nhóm món</option>
                {pickedMenu.stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <Button variant="outline" onClick={() => void bulk({ active: false })}>
              Ngừng bán
            </Button>
            <Button variant="outline" onClick={() => void bulk({ active: true })}>
              Mở bán
            </Button>
            {pickedBranches.length > 1 ? (
              <span className="text-white/80">
                Muốn đổi nhóm, khu chế biến thì chọn món của một chi nhánh.
              </span>
            ) : null}
            <button
              className="ml-auto text-white/80 hover:text-white"
              onClick={() => setSelected([])}
            >
              Bỏ chọn
            </button>
          </div>
        ) : null}
        <div className="admin-table-wrap thin-scroll overflow-x-auto">
          <table className="admin-table admin-select-table w-full text-sm">
            <thead>
              <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                <th className="w-8 py-2.5">
                  <Checkbox
                    aria-label="Chọn tất cả món đang hiển thị"
                    checked={visible.length > 0 && selectedCount === visible.length}
                    indeterminate={selectedCount > 0 && selectedCount < visible.length}
                    disabled={!list.length}
                    onChange={(v) => setSelected(v ? visible.map((p) => p.id) : [])}
                  />
                </th>
                <th className="font-semibold">Món</th>
                {merged ? <th className="font-semibold">Chi nhánh</th> : null}
                <th className="font-semibold">Nhóm</th>
                <th className="font-semibold">Khu chế biến</th>
                <th data-number>Giá bán (đ)</th>
                <th className="pl-4 font-semibold">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr
                  key={p.id}
                  aria-selected={selected.includes(p.id)}
                  onClick={() => setEditing({ branchId: p.branchId, id: p.id })}
                  className={cn(
                    "cursor-pointer border-b border-line-soft last:border-0 hover:bg-soft",
                    editing?.id === p.id && "bg-brand-50/60",
                  )}
                >
                  <td className="py-2.5" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      aria-label={`Chọn ${p.name}`}
                      checked={selected.includes(p.id)}
                      onChange={(v) =>
                        setSelected(v ? [...selected, p.id] : selected.filter((x) => x !== p.id))
                      }
                    />
                  </td>
                  <td className="py-2.5">
                    <button
                      type="button"
                      className="row-name flex items-center gap-3"
                      aria-label={"Sửa món " + p.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing({ branchId: p.branchId, id: p.id });
                      }}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sunk text-xs font-semibold text-ink-2">
                        {initials(p.name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold">{p.name}</span>
                        <span className="block text-xs font-normal text-subtle">
                          {p.code} · {p.unit}
                          {p.variantCount ? ` · ${p.variantCount} cỡ` : ""} ·{" "}
                          {p.taxRate === "DEFAULT"
                            ? "VAT chung"
                            : `VAT ${TAX_RATE_LABELS[p.taxRate as keyof typeof TAX_RATE_LABELS]}`}
                        </span>
                      </span>
                    </button>
                  </td>
                  {merged ? (
                    <td data-label="Chi nhánh">
                      <BranchName id={p.branchId} />
                    </td>
                  ) : null}
                  <td data-label="Nhóm">{p.categoryName}</td>
                  <td data-label="Khu chế biến">
                    {p.stationName ?? <span className="text-ghost">Chưa gán</span>}
                  </td>
                  <td data-number className="num font-semibold">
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
        <MoreRows shown={shown} total={list.length} onMore={() => setShown(shown + PAGE)} />
      </Card>
      {editing && editMenu ? (
        <BranchIn branch={editing.branchId}>
          <ProductEditor
            key={editing.id ?? "new"}
            productId={editing.id}
            kind="NORMAL"
            categories={editMenu.categories}
            stations={editMenu.stations}
            modifierGroups={editMenu.modifierGroups}
            noteGroups={editMenu.noteGroups}
            products={products.filter((p) => p.branchId === editing.branchId)}
            defaultCategoryId={
              editMenu.categories.some((c) => c.id === cat)
                ? cat
                : (editMenu.categories[0]?.id ?? "")
            }
            onSaved={() => {
              setEditing(null);
              void reload();
            }}
            onClose={() => setEditing(null)}
          />
        </BranchIn>
      ) : null}{" "}
    </div>
  );
}
