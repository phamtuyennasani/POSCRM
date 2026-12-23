"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Switch } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { useApi } from "@/lib/client/use-api";

interface Reason {
  id: string;
  kind: "ITEM" | "ORDER" | "DISCOUNT";
  text: string;
  active: boolean;
}

const KIND_LABEL = { ITEM: "Hủy món", ORDER: "Hủy đơn", DISCOUNT: "Giảm giá, sửa giá" } as const;

// Tab "Danh mục lý do" (1A.4.16, 1B.2.2): thu ngân bấm chọn nhanh khi hủy món, hủy đơn, giảm giá
export function ReasonsTab() {
  const { data, reload } = useApi<{ reasons: Reason[] }>("/api/admin/cancel-reasons");
  const apiFetch = useBranchApi();
  const { place } = useBranchScope();
  const [draft, setDraft] = useState<(Omit<Reason, "id"> & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const body = { kind: draft.kind, text: draft.text, active: draft.active };
      await apiFetch(
        draft.id ? `/api/admin/cancel-reasons/${draft.id}` : "/api/admin/cancel-reasons",
        { method: draft.id ? "PUT" : "POST", body },
      );
      toast.success("Đã lưu lý do");
      setDraft(null);
      reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-3">
      {(["ITEM", "ORDER", "DISCOUNT"] as const).map((kind) => {
        const list = (data?.reasons ?? []).filter((r) => r.kind === kind);
        return (
          <Card key={kind} className="pb-5">
            <CardHeader
              title={`Lý do ${KIND_LABEL[kind].toLowerCase()}`}
              description="Ngừng dùng thì không hiện ở thu ngân, nhật ký cũ vẫn giữ nguyên."
              actions={
                <Button
                  variant="outline"
                  onClick={() => setDraft({ kind, text: "", active: true })}
                >
                  + Thêm lý do
                </Button>
              }
            />
            <div className="mt-3 px-5">
              {list.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="flex w-full items-center justify-between border-b border-line-soft py-3 text-left last:border-0 hover:bg-sunk/50"
                  onClick={() => setDraft({ ...r })}
                >
                  <span className={r.active ? "font-semibold" : "text-subtle line-through"}>
                    {r.text}
                  </span>
                  {!r.active ? <Badge tone="gray">Ngừng</Badge> : null}
                </button>
              ))}
              {list.length === 0 ? <Empty title="Chưa có lý do" /> : null}
            </div>
          </Card>
        );
      })}
      <Dialog
        open={!!draft}
        onClose={() => setDraft(null)}
        title={
          draft?.id
            ? "Sửa lý do"
            : `Thêm lý do ${draft ? KIND_LABEL[draft.kind].toLowerCase() : ""}`
        }
        description={place}
        footer={
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            Lưu
          </Button>
        }
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            <Field label="Lý do" required>
              <Input
                data-autofocus
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                placeholder={
                  draft.kind === "DISCOUNT" ? "Ví dụ: Khách quen" : "Ví dụ: Khách đổi món"
                }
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
