"use client";
import { useConfirm } from "@/components/ui/confirm";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Empty } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Switch } from "@/components/ui/field";
import { MultiChips } from "@/components/ui/chips";
import { MoneyInput } from "@/components/ui/money-input";
import { toast } from "@/components/ui/toast";
import type { CategoryRow } from "@/components/menu/types";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { formatMoney } from "@/lib/format";

interface GroupRow {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  allowQuantity: boolean;
  active: boolean;
  modifiers: { id?: string; name: string; price: number; active: boolean }[];
  categoryIds: string[];
  categoryNames: string[];
  products: { id: string; name: string }[];
}

type Draft = Omit<GroupRow, "id" | "categoryNames" | "products"> & { id?: string };

// Topping và nhóm lựa chọn (1A.1.6): có cộng tiền hoặc không, gắn vào món hoặc nhóm món.
export function ModifiersClient(props: {
  intro: string;
  groups: GroupRow[];
  categories: CategoryRow[];
}) {
  const ask = useConfirm();
  const apiFetch = useBranchApi();
  const { place } = useBranchScope();
  const [groups, setGroups] = useState(props.groups);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const body = { ...draft, modifiers: draft.modifiers.filter((m) => m.name.trim()) };
      await apiFetch(
        draft.id
          ? `/api/admin/menu/modifier-groups/${draft.id}`
          : "/api/admin/menu/modifier-groups",
        {
          method: draft.id ? "PUT" : "POST",
          body,
        },
      );
      toast.success("Đã lưu nhóm lựa chọn");
      setDraft(null);
      setGroups((await apiFetch<{ groups: GroupRow[] }>("/api/admin/menu/modifier-groups")).groups);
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
        title: "Xóa nhóm lựa chọn?",
        message: `Xóa nhóm “${draft.name}”. Các món đã gọi vẫn giữ topping cũ.`,
        action: "Xóa nhóm",
        danger: true,
      }))
    )
      return;
    try {
      await apiFetch(`/api/admin/menu/modifier-groups/${draft.id}`, { method: "DELETE" });
      setDraft(null);
      setGroups((await apiFetch<{ groups: GroupRow[] }>("/api/admin/menu/modifier-groups")).groups);
    } catch (e) {
      toast.error("Không xóa được", errorMessage(e));
    }
  }

  const rule = (g: { minSelect: number; maxSelect: number }) =>
    g.minSelect > 0
      ? `Bắt buộc chọn ${g.minSelect}${g.maxSelect > g.minSelect ? ` đến ${g.maxSelect}` : ""}`
      : g.maxSelect > 0
        ? `Chọn tối đa ${g.maxSelect}`
        : "Không bắt buộc, chọn bao nhiêu cũng được";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Thực đơn", "Topping, lựa chọn"]}
        title="Topping, lựa chọn"
        description={props.intro}
        actions={
          <Button
            variant="primary"
            onClick={() =>
              setDraft({
                name: "",
                minSelect: 0,
                maxSelect: 0,
                allowQuantity: false,
                active: true,
                modifiers: [{ name: "", price: 0, active: true }],
                categoryIds: [],
              })
            }
          >
            + Thêm nhóm
          </Button>
        }
      />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-4">
        {groups.map((g) => (
          <Card key={g.id} className="flex flex-col gap-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">{g.name}</div>
                <div className="text-xs text-subtle">{rule(g)}</div>
              </div>
              <div className="flex items-center gap-1.5">
                {!g.active ? <Badge tone="gray">Ngừng</Badge> : null}
                <Button size="sm" variant="ghost" onClick={() => setDraft({ ...g })}>
                  Sửa
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {g.modifiers.map((m) => (
                <span
                  key={m.id ?? m.name}
                  className="rounded-full bg-sunk px-2.5 py-1 text-xs font-semibold"
                >
                  {m.name}
                  {m.price ? (
                    <span className="text-brand-700"> +{formatMoney(m.price)}</span>
                  ) : null}
                </span>
              ))}
            </div>
            <div className="text-xs text-subtle">
              Gắn cho:{" "}
              {[...g.categoryNames.map((n) => `nhóm ${n}`), ...g.products.map((p) => p.name)].join(
                ", ",
              ) || "chưa gắn"}
            </div>
          </Card>
        ))}
      </div>
      {groups.length === 0 ? <Empty title="Chưa có nhóm topping, lựa chọn" /> : null}

      <Dialog
        open={!!draft}
        onClose={() => setDraft(null)}
        size="lg"
        title={draft?.id ? `Sửa nhóm "${draft.name}"` : "Thêm nhóm topping, lựa chọn"}
        description={place}
        footer={
          <>
            {draft?.id ? (
              <Button variant="danger" className="mr-auto" onClick={() => void remove()}>
                Xóa nhóm
              </Button>
            ) : null}
            <Button variant="primary" loading={busy} onClick={() => void save()}>
              Lưu
            </Button>
          </>
        }
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_120px_130px] max-sm:[&>:first-child]:col-span-2">
              <Field label="Tên nhóm" required>
                <Input
                  data-autofocus
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Ví dụ: Thêm topping"
                />
              </Field>
              <Field label="Chọn ít nhất" hint="0 là không bắt buộc">
                <Input
                  inputMode="numeric"
                  value={String(draft.minSelect)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      minSelect: Number(e.target.value.replace(/\D/g, "")) || 0,
                    })
                  }
                />
              </Field>
              <Field label="Chọn nhiều nhất" hint="0 là không giới hạn">
                <Input
                  inputMode="numeric"
                  value={String(draft.maxSelect)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      maxSelect: Number(e.target.value.replace(/\D/g, "")) || 0,
                    })
                  }
                />
              </Field>
            </div>
            <Switch
              checked={draft.allowQuantity}
              onChange={(v) => setDraft({ ...draft, allowQuantity: v })}
              text="Cho chọn một topping nhiều lần (ví dụ thêm 2 trứng)"
            />
            <Field label="Các lựa chọn" hint="Giá 0 là không cộng tiền" group>
              <div className="flex flex-col gap-2">
                {draft.modifiers.map((m, i) => (
                  <div
                    key={m.id ?? i}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(98px,35%)_40px] gap-2 sm:grid-cols-[1fr_150px_40px]"
                  >
                    <Input
                      value={m.name}
                      placeholder="Tên lựa chọn"
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          modifiers: draft.modifiers.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x,
                          ),
                        })
                      }
                    />
                    <MoneyInput
                      value={m.price}
                      onChange={(v) =>
                        setDraft({
                          ...draft,
                          modifiers: draft.modifiers.map((x, j) =>
                            j === i ? { ...x, price: v ?? 0 } : x,
                          ),
                        })
                      }
                    />
                    <button
                      type="button"
                      aria-label="Bỏ lựa chọn"
                      className="flex items-center justify-center rounded-ctl text-subtle hover:bg-sunk"
                      onClick={() =>
                        setDraft({ ...draft, modifiers: draft.modifiers.filter((_, j) => j !== i) })
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      modifiers: [...draft.modifiers, { name: "", price: 0, active: true }],
                    })
                  }
                >
                  <Plus size={15} /> Thêm lựa chọn
                </Button>
              </div>
            </Field>
            <Field
              group
              label="Gắn cho nhóm món"
              hint="Món trong nhóm và nhóm con đều có lựa chọn này"
            >
              <MultiChips
                value={draft.categoryIds}
                onChange={(v) => setDraft({ ...draft, categoryIds: v })}
                items={props.categories
                  .filter((c) => c.active)
                  .map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Switch
              checked={draft.active}
              onChange={(v) => setDraft({ ...draft, active: v })}
              text="Đang dùng"
            />
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
