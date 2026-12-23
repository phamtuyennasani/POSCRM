"use client";
import { useBranchApi, useBranchScope, useBranchUrl } from "@/lib/client/branch-scope";
import { useConfirm } from "@/components/ui/confirm";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Plus, Trash2, Utensils, Settings2, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/field";
import { Chips, MultiChips } from "@/components/ui/chips";
import { MoneyInput } from "@/components/ui/money-input";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { shrinkImage } from "@/lib/client/image";
import { TAX_RATE_CODES, TAX_RATE_LABELS, UNITS } from "@/modules/menu/labels";
import {
  categoryOptions,
  emptyProduct,
  type CategoryRow,
  type Option,
  type ProductDetail,
  type ProductRow,
} from "./types";

// Ô sửa món dùng chung cho trang Món và trang Combo (1A.1.3 đến 1A.1.9, 1A.1.15). Món lưu vào chi nhánh của
// khối đang chứa ô này; nhóm món, khu chế biến, topping truyền vào phải là của đúng chi nhánh đó.

export function ProductEditor({
  productId,
  kind,
  categories,
  stations,
  modifierGroups,
  noteGroups,
  products,
  defaultCategoryId,
  onSaved,
  onClose,
}: {
  productId: string | null; // null là thêm mới
  kind: "NORMAL" | "COMBO";
  categories: CategoryRow[];
  stations: Option[];
  modifierGroups: Option[];
  noteGroups: Option[];
  products: ProductRow[]; // để chọn món thành phần combo
  defaultCategoryId: string;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const ask = useConfirm();
  const apiFetch = useBranchApi();
  const scoped = useBranchUrl();
  const { place } = useBranchScope();
  const [draft, setDraft] = useState<ProductDetail | null>(
    productId ? null : emptyProduct(defaultCategoryId, kind),
  );
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!productId) return;
    let alive = true;
    apiFetch<{ product: ProductDetail }>(`/api/admin/menu/products/${productId}`)
      .then((r) => alive && setDraft({ ...r.product, image: r.product.image }))
      .catch((e) => {
        if (alive) setLoadError(errorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [apiFetch, productId]);

  if (!draft)
    return (
      <Dialog
        open
        size="lg"
        title={loadError ? "Không tải được món" : "Đang tải món"}
        onClose={onClose}
      >
        {loadError ? (
          <p role="alert">{loadError}</p>
        ) : (
          <div className="h-40 motion-safe:animate-pulse rounded-ctl bg-sunk" />
        )}
      </Dialog>
    );
  const set = <K extends keyof ProductDetail>(k: K, v: ProductDetail[K]) =>
    setDraft({ ...draft, [k]: v });
  const isCombo = draft.kind === "COMBO";
  const components = products.filter((p) => p.kind !== "COMBO" && p.id !== draft.id);

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const body = { ...draft, code: draft.code || null, tags: draft.tags.filter(Boolean) };
      const r = await apiFetch<{ id: string }>(
        draft.id ? `/api/admin/menu/products/${draft.id}` : "/api/admin/menu/products",
        { method: draft.id ? "PUT" : "POST", body },
      );
      toast.success(
        draft.id ? "Đã lưu món" : "Đã thêm món",
        "Hóa đơn cũ vẫn giữ tên và giá tại lúc gọi món.",
      );
      onSaved(r.id);
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (
      !draft?.id ||
      !(await ask({
        title: "Xóa món khỏi thực đơn?",
        message: `Xóa “${draft.name}” khỏi thực đơn. Hóa đơn cũ vẫn giữ món này.`,
        action: "Xóa món",
        danger: true,
      }))
    )
      return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/menu/products/${draft.id}`, { method: "DELETE" });
      toast.success("Đã xóa món");
      onSaved("");
    } catch (e) {
      toast.error("Không xóa được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function pickImage(file: File | undefined) {
    if (!file) return;
    try {
      set("image", await shrinkImage(file));
    } catch (e) {
      toast.error("Không dùng được ảnh này", errorMessage(e));
    }
  }

  return (
    <Dialog
      open
      size="lg"
      title={draft.id ? (isCombo ? "Sửa combo" : "Sửa món") : isCombo ? "Thêm combo" : "Thêm món"}
      description={[draft.id ? draft.code : null, place].filter(Boolean).join(" · ") || undefined}
      onClose={onClose}
      dismissable={!busy}
      footer={
        <>
          {draft.id ? (
            <Button className="mr-auto" variant="danger" disabled={busy} onClick={remove}>
              Xóa
            </Button>
          ) : null}

          <Button disabled={busy} onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            Lưu thay đổi
          </Button>
        </>
      }
    >
      <section className="admin-form-section">
        <h3>
          <Utensils size={18} aria-hidden />
          {isCombo ? "Thông tin combo" : "Thông tin món"}
        </h3>
        <div className="grid gap-4">
          <div className="admin-form-grid">
            <Field label={isCombo ? "Tên combo" : "Tên món"} required>
              <Input
                data-autofocus
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Ví dụ: Lẩu thái hải sản"
              />
            </Field>
            <Field label="Mã món">
              <Input
                placeholder="Tự tạo nếu để trống"
                value={draft.code}
                onChange={(e) => set("code", e.target.value.toUpperCase())}
              />
            </Field>
          </div>
          <div className="admin-form-grid">
            <Field label="Nhóm món" required>
              <Select value={draft.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                {categoryOptions(categories).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Đơn vị tính">
              <Input
                list="units"
                value={draft.byWeight ? "kg" : draft.unit}
                disabled={draft.byWeight}
                onChange={(e) => set("unit", e.target.value)}
              />
              <datalist id="units">
                {UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </Field>
          </div>

          <div className="admin-form-grid">
            <Field
              label={draft.byWeight ? "Giá mỗi kg" : "Giá bán"}
              required
              hint="Giá đã gồm thuế theo cài đặt thuế"
            >
              <MoneyInput value={draft.price} onChange={(v) => set("price", v ?? 0)} />
            </Field>
            {!isCombo ? (
              <div className="flex flex-col justify-center gap-1 rounded-ctl bg-soft px-3 py-2.5">
                <Switch
                  checked={draft.byWeight}
                  onChange={(v) => set("byWeight", v)}
                  text="Bán theo cân"
                />
                <span className="text-xs text-subtle">
                  Gọi số cân ước lượng, nhập cân thực tế sau. Chưa cân thì chưa thanh toán được.
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            <Switch
              checked={draft.active}
              onChange={(v) => set("active", v)}
              text={draft.active ? "Đang bán" : "Ngừng bán"}
            />
            {draft.soldOut ? <Badge tone="amber">Hết tạm thời</Badge> : null}
          </div>
        </div>
      </section>
      <section className="admin-form-section">
        <h3>
          <Settings2 size={18} aria-hidden />
          Chế biến và bán hàng
        </h3>
        <div className="grid gap-4">
          <Field group label="Khu chế biến">
            <Chips
              value={draft.stationId ?? ""}
              onChange={(v) => set("stationId", v || null)}
              items={[
                { value: "", label: "Theo nhóm món" },
                ...stations.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </Field>

          <Field group label="Thuế GTGT">
            <Chips
              value={draft.alcoholTobacco ? "R10" : draft.taxRate}
              onChange={(v) => set("taxRate", v)}
              items={TAX_RATE_CODES.map((c) => ({ value: c, label: TAX_RATE_LABELS[c] }))}
            />
            <div className="mt-2">
              <Switch
                checked={draft.alcoholTobacco}
                onChange={(v) =>
                  setDraft({ ...draft, alcoholTobacco: v, taxRate: v ? "R10" : draft.taxRate })
                }
                text="Bia, rượu, thuốc lá (không được giảm thuế, luôn 10%)"
              />
            </div>
          </Field>

          {!isCombo ? (
            <Field label="Cỡ món" hint="Thêm cỡ khi mỗi cỡ có giá riêng." group>
              <div className="flex flex-col gap-2">
                {draft.variants.map((v, i) => (
                  <div
                    key={v.id ?? i}
                    className="grid grid-cols-[minmax(0,1fr)_72px_40px] gap-2 sm:grid-cols-[minmax(0,1fr)_116px_152px_40px] max-sm:[&>div]:col-span-2 max-sm:[&>input:nth-child(2)]:col-span-2"
                  >
                    <Input
                      aria-label={"Tên cỡ " + (i + 1)}
                      value={v.name}
                      placeholder="Tên cỡ"
                      onChange={(e) =>
                        set(
                          "variants",
                          draft.variants.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                    />
                    <Input
                      aria-label={"Mã cỡ " + (i + 1)}
                      value={v.code ?? ""}
                      placeholder="Mã cỡ"
                      onChange={(e) =>
                        set(
                          "variants",
                          draft.variants.map((x, j) =>
                            j === i ? { ...x, code: e.target.value.toUpperCase() } : x,
                          ),
                        )
                      }
                    />
                    <MoneyInput
                      aria-label={"Giá cỡ " + (i + 1)}
                      value={v.price}
                      onChange={(p) =>
                        set(
                          "variants",
                          draft.variants.map((x, j) => (j === i ? { ...x, price: p ?? 0 } : x)),
                        )
                      }
                    />
                    <button
                      type="button"
                      aria-label="Bỏ cỡ"
                      onClick={() =>
                        set(
                          "variants",
                          draft.variants.filter((_, j) => j !== i),
                        )
                      }
                      className="flex items-center justify-center rounded-ctl text-subtle hover:bg-sunk"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  className="self-start"
                  onClick={() =>
                    set("variants", [
                      ...draft.variants,
                      { name: "", price: draft.price, active: true },
                    ])
                  }
                >
                  <Plus size={15} /> Thêm cỡ
                </Button>
              </div>
            </Field>
          ) : null}

          {isCombo ? (
            <ComboSection draft={draft} setDraft={setDraft} components={components} />
          ) : (
            <>
              <Field
                group
                label="Lựa chọn và topping"
                hint="Nhóm gắn theo nhóm món cũng áp dụng cho món này"
              >
                <MultiChips
                  value={draft.modifierGroupIds}
                  onChange={(v) => set("modifierGroupIds", v)}
                  items={modifierGroups.map((g) => ({ value: g.id, label: g.name }))}
                  empty="Chưa có nhóm lựa chọn. Tạo ở trang Topping, lựa chọn."
                />
              </Field>
              <Field group label="Ghi chú mẫu">
                <MultiChips
                  value={draft.noteGroupIds}
                  onChange={(v) => set("noteGroupIds", v)}
                  items={noteGroups.map((g) => ({ value: g.id, label: g.name }))}
                  empty="Chưa có ghi chú mẫu. Tạo ở trang Nhóm món, ghi chú mẫu."
                />
              </Field>
            </>
          )}
        </div>
      </section>
      <section className="admin-form-section">
        <h3>
          <Images size={18} aria-hidden />
          Hình ảnh và mô tả
        </h3>
        <div className="grid gap-4">
          <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-xl border border-dashed border-line-2 bg-soft text-subtle hover:bg-sunk"
              >
                {draft.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.image} alt="" className="h-full w-full object-cover" />
                ) : draft.id && draft.image === undefined ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={scoped(`/api/menu/products/${draft.id}/image`)}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ImagePlus size={22} />
                )}
              </button>
              {draft.image ? (
                <button
                  type="button"
                  className="text-xs text-danger-700"
                  onClick={() => set("image", null)}
                >
                  Bỏ ảnh
                </button>
              ) : null}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => void pickImage(e.target.files?.[0])}
              />
            </div>
            <div className="flex flex-col gap-3">
              <Field label="Mô tả cho khách">
                <Textarea
                  value={draft.description ?? ""}
                  onChange={(e) => set("description", e.target.value)}
                  className="min-h-[60px]"
                />
              </Field>
            </div>
          </div>
          <div className="admin-form-grid">
            <Field label="Nhãn" hint="Cách nhau dấu phẩy, ví dụ: cay, món mới">
              <Input
                value={draft.tags.join(", ")}
                onChange={(e) =>
                  set(
                    "tags",
                    e.target.value.split(",").map((t) => t.trim()),
                  )
                }
              />
            </Field>
            <Field label="Mã vạch">
              <Input value={draft.barcode ?? ""} onChange={(e) => set("barcode", e.target.value)} />
            </Field>
          </div>
        </div>
      </section>
    </Dialog>
  );
}

function ComboSection({
  draft,
  setDraft,
  components,
}: {
  draft: ProductDetail;
  setDraft: (d: ProductDetail) => void;
  components: ProductRow[];
}) {
  const combo = draft.combo;
  const setCombo = (c: ProductDetail["combo"]) => setDraft({ ...draft, combo: c });
  const first = components[0]?.id ?? "";
  const productSelect = (value: string, onChange: (v: string) => void) => (
    <Select aria-label="Món trong combo" value={value} onChange={(e) => onChange(e.target.value)}>
      {components.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name} · {p.code}
        </option>
      ))}
    </Select>
  );
  return (
    <>
      <Field
        label="Món cố định trong combo"
        group
        hint="Dòng con giá 0, đi về đúng khu chế biến của từng món"
      >
        <div className="flex flex-col gap-2">
          {combo.items.map((it, i) => (
            <div
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_64px_40px] sm:grid-cols-[minmax(0,1fr)_90px_40px] gap-2"
            >
              {productSelect(it.productId, (v) =>
                setCombo({
                  ...combo,
                  items: combo.items.map((x, j) => (j === i ? { ...x, productId: v } : x)),
                }),
              )}
              <Input
                inputMode="decimal"
                aria-label={"Số lượng món " + (i + 1)}
                value={String(it.quantity)}
                onChange={(e) =>
                  setCombo({
                    ...combo,
                    items: combo.items.map((x, j) =>
                      j === i
                        ? { ...x, quantity: Number(e.target.value.replace(",", ".")) || 0 }
                        : x,
                    ),
                  })
                }
              />
              <button
                type="button"
                aria-label="Bỏ món"
                onClick={() => setCombo({ ...combo, items: combo.items.filter((_, j) => j !== i) })}
                className="flex items-center justify-center rounded-ctl text-subtle hover:bg-sunk"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <Button
            variant="outline"
            className="self-start"
            disabled={!first}
            onClick={() =>
              setCombo({ ...combo, items: [...combo.items, { productId: first, quantity: 1 }] })
            }
          >
            <Plus size={15} /> Thêm món cố định
          </Button>
        </div>
      </Field>

      <Field label="Nhóm món khách tự chọn" hint="Ví dụ: chọn 1 trong 3 món chính, chọn 2 đồ uống">
        <div className="flex flex-col gap-3">
          {combo.groups.map((g, gi) => {
            const setGroup = (ng: typeof g) =>
              setCombo({ ...combo, groups: combo.groups.map((x, j) => (j === gi ? ng : x)) });
            return (
              <div key={gi} className="rounded-xl border border-line p-3">
                <div className="grid grid-cols-[1fr_1fr_40px] sm:grid-cols-[minmax(0,1fr)_104px_104px_40px] items-end gap-2">
                  <Field label="Tên nhóm" className="max-sm:col-span-full">
                    <Input
                      value={g.name}
                      onChange={(e) => setGroup({ ...g, name: e.target.value })}
                    />
                  </Field>
                  <Field label="Ít nhất">
                    <Input
                      inputMode="numeric"
                      value={String(g.minSelect)}
                      onChange={(e) =>
                        setGroup({
                          ...g,
                          minSelect: Number(e.target.value.replace(/\D/g, "")) || 0,
                        })
                      }
                    />
                  </Field>
                  <Field label="Nhiều nhất">
                    <Input
                      inputMode="numeric"
                      value={String(g.maxSelect)}
                      onChange={(e) =>
                        setGroup({
                          ...g,
                          maxSelect: Number(e.target.value.replace(/\D/g, "")) || 0,
                        })
                      }
                    />
                  </Field>
                  <button
                    type="button"
                    aria-label="Bỏ nhóm"
                    onClick={() =>
                      setCombo({ ...combo, groups: combo.groups.filter((_, j) => j !== gi) })
                    }
                    className="flex h-[42px] items-center justify-center rounded-ctl text-subtle hover:bg-sunk"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="mt-2 flex flex-col gap-2">
                  {g.items.map((it, ii) => (
                    <div
                      key={ii}
                      className="grid grid-cols-[minmax(0,1fr)_40px] max-sm:[&>select]:col-span-full sm:grid-cols-[minmax(0,1fr)_130px_40px] gap-2"
                    >
                      {productSelect(it.productId, (v) =>
                        setGroup({
                          ...g,
                          items: g.items.map((x, j) => (j === ii ? { ...x, productId: v } : x)),
                        }),
                      )}
                      <MoneyInput
                        aria-label={"Phụ thu món " + (ii + 1)}
                        value={it.extraPrice}
                        placeholder="Phụ thu"
                        onChange={(v) =>
                          setGroup({
                            ...g,
                            items: g.items.map((x, j) =>
                              j === ii ? { ...x, extraPrice: v ?? 0 } : x,
                            ),
                          })
                        }
                      />
                      <button
                        type="button"
                        aria-label="Bỏ món"
                        onClick={() =>
                          setGroup({ ...g, items: g.items.filter((_, j) => j !== ii) })
                        }
                        className="flex items-center justify-center rounded-ctl text-subtle hover:bg-sunk"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                  <Button
                    variant="ghost"
                    className="self-start"
                    disabled={!first}
                    onClick={() =>
                      setGroup({ ...g, items: [...g.items, { productId: first, extraPrice: 0 }] })
                    }
                  >
                    <Plus size={15} /> Thêm món để chọn
                  </Button>
                </div>
              </div>
            );
          })}
          <Button
            variant="outline"
            className="self-start"
            disabled={!first}
            onClick={() =>
              setCombo({
                ...combo,
                groups: [
                  ...combo.groups,
                  {
                    name: `Nhóm ${combo.groups.length + 1}`,
                    minSelect: 1,
                    maxSelect: 1,
                    items: [],
                  },
                ],
              })
            }
          >
            <Plus size={15} /> Thêm nhóm tự chọn
          </Button>
        </div>
      </Field>
    </>
  );
}
