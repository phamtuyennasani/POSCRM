"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/field";
import { Chips, MultiChips } from "@/components/ui/chips";
import { toast } from "@/components/ui/toast";
import { categoryOptions, type CategoryRow, type Option } from "@/components/menu/types";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { cn } from "@/lib/cn";

interface NoteGroupRow {
  id: string;
  name: string;
  allProducts: boolean;
  active: boolean;
  notes: string[];
  categoryIds: string[];
  categoryNames: string[];
  productNames: string[];
}

// Nhóm món nhiều cấp (1A.1.2) và ghi chú mẫu (1A.1.7).
export function CategoriesClient(props: {
  intro: string;
  categories: CategoryRow[];
  noteGroups: NoteGroupRow[];
  stations: Option[];
}) {
  const apiFetch = useBranchApi();
  const { place } = useBranchScope();
  const [categories, setCategories] = useState(props.categories);
  const [noteGroups, setNoteGroups] = useState(props.noteGroups);
  const [cat, setCat] = useState<(Partial<CategoryRow> & { name: string }) | null>(null);
  const [note, setNote] = useState<
    (Partial<NoteGroupRow> & { name: string; notesText: string }) | null
  >(null);
  const [busy, setBusy] = useState(false);

  async function reload() {
    const [c, n] = await Promise.all([
      apiFetch<{ categories: CategoryRow[] }>("/api/admin/menu/categories"),
      apiFetch<{ groups: NoteGroupRow[] }>("/api/admin/menu/note-groups"),
    ]);
    setCategories(c.categories);
    setNoteGroups(n.groups);
  }

  async function saveCategory() {
    if (!cat) return;
    setBusy(true);
    try {
      const body = {
        name: cat.name,
        parentId: cat.parentId || null,
        stationId: cat.stationId || null,
        active: cat.active ?? true,
      };
      await apiFetch(
        cat.id ? `/api/admin/menu/categories/${cat.id}` : "/api/admin/menu/categories",
        {
          method: cat.id ? "PUT" : "POST",
          body,
        },
      );
      toast.success("Đã lưu nhóm món");
      setCat(null);
      await reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function move(c: CategoryRow, dir: -1 | 1) {
    const siblings = categories.filter((x) => x.parentId === c.parentId);
    const i = siblings.findIndex((x) => x.id === c.id);
    const j = i + dir;
    if (j < 0 || j >= siblings.length) return;
    const ids = siblings.map((x) => x.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await apiFetch("/api/admin/menu/categories/reorder", { method: "PUT", body: { ids } });
      await reload();
    } catch (e) {
      toast.error("Không đổi được thứ tự", errorMessage(e));
    }
  }

  async function saveNote() {
    if (!note) return;
    setBusy(true);
    try {
      const body = {
        name: note.name,
        allProducts: note.allProducts ?? false,
        active: note.active ?? true,
        notes: note.notesText
          .split(/\n|,/)
          .map((s) => s.trim())
          .filter(Boolean),
        categoryIds: note.categoryIds ?? [],
      };
      await apiFetch(
        note.id ? `/api/admin/menu/note-groups/${note.id}` : "/api/admin/menu/note-groups",
        {
          method: note.id ? "PUT" : "POST",
          body,
        },
      );
      toast.success("Đã lưu ghi chú mẫu");
      setNote(null);
      await reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const tree = categoryOptions(categories);
  const byId = new Map(categories.map((c) => [c.id, c]));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Thực đơn", "Nhóm món"]}
        title="Nhóm món, ghi chú mẫu"
        description={props.intro}
        actions={
          <Button variant="primary" onClick={() => setCat({ name: "", active: true })}>
            + Thêm nhóm
          </Button>
        }
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="pb-3">
          <CardHeader
            title="Nhóm món"
            description={`${categories.filter((c) => !c.parentId).length} nhóm cấp 1 · ${categories.length} nhóm`}
          />
          <ul className="mt-2 flex flex-col px-5">
            {tree.map((t) => {
              const c = byId.get(t.id)!;
              return (
                <li
                  key={c.id}
                  className="flex items-center gap-2 border-b border-line-soft py-2.5 last:border-0"
                  style={{ paddingLeft: t.depth * 24 }}
                >
                  <div className="flex">
                    <button
                      aria-label="Lên"
                      className="grid size-8 place-items-center rounded-ctl text-subtle hover:bg-sunk hover:text-ink"
                      onClick={() => void move(c, -1)}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      aria-label="Xuống"
                      className="grid size-8 place-items-center rounded-ctl text-subtle hover:bg-sunk hover:text-ink"
                      onClick={() => void move(c, 1)}
                    >
                      <ArrowDown size={16} />
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={cn("font-semibold", !c.active && "text-subtle line-through")}>
                      {c.name}
                    </div>
                    <div className="text-xs text-subtle">
                      {c.productCount} món{c.stationName ? ` · ${c.stationName}` : ""}
                    </div>
                  </div>
                  {!c.active ? <Badge tone="gray">Ngừng dùng</Badge> : null}
                  <Button size="sm" variant="ghost" onClick={() => setCat({ ...c })}>
                    <Pencil size={14} /> Sửa
                  </Button>
                </li>
              );
            })}
          </ul>
          {categories.length === 0 ? <Empty title="Chưa có nhóm món" /> : null}
        </Card>

        <Card className="pb-3">
          <CardHeader
            title="Ghi chú mẫu"
            description="Thu ngân bấm chọn nhanh khi gọi món. Gắn theo nhóm món hoặc cho tất cả món."
            actions={
              <Button
                variant="outline"
                onClick={() =>
                  setNote({ name: "", notesText: "", allProducts: false, categoryIds: [] })
                }
              >
                + Nhóm ghi chú
              </Button>
            }
          />
          <div className="mt-3 flex flex-col gap-3 px-5">
            {noteGroups.map((g) => (
              <div key={g.id} className="rounded-xl border border-line p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{g.name}</div>
                    <div className="text-xs text-subtle">
                      Gắn cho:{" "}
                      {g.allProducts
                        ? "Tất cả món"
                        : [...g.categoryNames, ...g.productNames].join(", ") || "chưa gắn"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setNote({ ...g, notesText: g.notes.join("\n") })}
                  >
                    Sửa
                  </Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {g.notes.map((n) => (
                    <span
                      key={n}
                      className="rounded-full bg-sunk px-2.5 py-1 text-xs font-semibold"
                    >
                      {n}
                    </span>
                  ))}
                </div>
              </div>
            ))}
            {noteGroups.length === 0 ? <Empty title="Chưa có ghi chú mẫu" /> : null}
          </div>
        </Card>
      </div>

      <Dialog
        open={!!cat}
        onClose={() => setCat(null)}
        title={cat?.id ? `Sửa nhóm "${cat.name}"` : "Thêm nhóm món"}
        description={place}
        footer={
          <Button variant="primary" loading={busy} onClick={() => void saveCategory()}>
            Lưu
          </Button>
        }
      >
        {cat ? (
          <div className="flex flex-col gap-4">
            <Field label="Tên nhóm" required>
              <Input
                data-autofocus
                value={cat.name}
                onChange={(e) => setCat({ ...cat, name: e.target.value })}
              />
            </Field>
            <Field label="Thuộc nhóm">
              <Select
                value={cat.parentId ?? ""}
                onChange={(e) => setCat({ ...cat, parentId: e.target.value || null })}
              >
                <option value="">Không (nhóm cấp 1)</option>
                {tree
                  .filter((t) => t.id !== cat.id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field
              group
              label="Khu chế biến mặc định"
              hint="Món trong nhóm tự nhận khu này nếu món không chọn khu riêng"
            >
              <Chips
                value={cat.stationId ?? ""}
                onChange={(v) => setCat({ ...cat, stationId: v || null })}
                items={[
                  { value: "", label: "Theo nhóm cha" },
                  ...props.stations.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            </Field>
            <Switch
              checked={cat.active ?? true}
              onChange={(v) => setCat({ ...cat, active: v })}
              text="Đang dùng (ngừng dùng thì nhóm và món bên trong ẩn ở thu ngân)"
            />
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={!!note}
        onClose={() => setNote(null)}
        title={note?.id ? `Sửa ghi chú "${note.name}"` : "Thêm nhóm ghi chú"}
        description={place}
        footer={
          <Button variant="primary" loading={busy} onClick={() => void saveNote()}>
            Lưu
          </Button>
        }
      >
        {note ? (
          <div className="flex flex-col gap-4">
            <Field label="Tên nhóm ghi chú" required>
              <Input
                data-autofocus
                value={note.name}
                onChange={(e) => setNote({ ...note, name: e.target.value })}
                placeholder="Ví dụ: Độ cay"
              />
            </Field>
            <Field label="Các ghi chú" hint="Mỗi dòng một ghi chú">
              <Textarea
                className="min-h-[120px]"
                value={note.notesText}
                onChange={(e) => setNote({ ...note, notesText: e.target.value })}
                placeholder={"Không cay\nÍt cay\nCay vừa"}
              />
            </Field>
            <Switch
              checked={note.allProducts ?? false}
              onChange={(v) => setNote({ ...note, allProducts: v })}
              text="Gắn cho tất cả món"
            />
            {!note.allProducts ? (
              <Field group label="Gắn cho nhóm món">
                <MultiChips
                  value={note.categoryIds ?? []}
                  onChange={(v) => setNote({ ...note, categoryIds: v })}
                  items={categories
                    .filter((c) => c.active)
                    .map((c) => ({ value: c.id, label: c.name }))}
                />
              </Field>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
