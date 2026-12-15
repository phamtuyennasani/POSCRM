"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { MultiChips } from "@/components/ui/chips";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import type { SettingsMap } from "@/modules/settings/registry";

interface DefaultItem {
  productId: string;
  quantity: number;
  perGuest: boolean;
  orderTypes: string[];
  active: boolean;
}

// Tab "Gọi món, bếp" (1A.4.8, 1A.4.9, 1A.4.14, 1A.4.20, 1A.4.21, 1B.1.9)
export function OrderingTab({
  s,
  set,
}: {
  s: SettingsMap;
  set: <K extends keyof SettingsMap>(k: K, v: SettingsMap[K]) => void;
}) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card className="pb-5">
        <CardHeader title="Gọi món và gửi bếp" description="Lưu bằng nút Lưu ở trên cùng." />
        <div className="mt-4 flex flex-col gap-4 px-5">
          <Switch
            checked={s["order.newItemsFirst"]}
            onChange={(v) => set("order.newItemsFirst", v)}
            text="Món mới gọi hiện ở đầu đơn (tắt: ở cuối đơn)"
          />
          <Switch
            checked={s["order.autoSendOnProvisional"]}
            onChange={(v) => set("order.autoSendOnProvisional", v)}
            text="In tạm tính thì tự gửi bếp món chưa gửi"
          />
          <Switch
            checked={s["order.autoSendOnPayment"]}
            onChange={(v) => set("order.autoSendOnPayment", v)}
            text="Thanh toán thì tự gửi bếp món chưa gửi"
          />
          <Switch
            checked={s["kitchen.splitCombo"]}
            onChange={(v) => set("kitchen.splitCombo", v)}
            text="Tách món trong combo về đúng khu chế biến của từng món (tắt: cả combo in về khu của combo)"
          />
          <Switch
            checked={s["kitchen.tableNotice"]}
            onChange={(v) => set("kitchen.tableNotice", v)}
            text="In phiếu báo cho bếp khi chuyển, ghép, tách bàn (thu ngân vẫn bỏ chọn được từng lần)"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nhắc món làm lâu sau (phút)" hint="0 là không nhắc">
              <Input
                type="number"
                min={0}
                max={240}
                value={s["kitchen.remindMinutes"]}
                onChange={(e) => set("kitchen.remindMinutes", Number(e.target.value))}
              />
            </Field>
            <Field label="Món hết tự bán lại lúc" hint="Để trống: theo giờ cắt ngày">
              <Input
                type="time"
                value={s["menu.soldOutResetAt"]}
                onChange={(e) => set("menu.soldOutResetAt", e.target.value)}
              />
            </Field>
          </div>
        </div>
      </Card>
      <DefaultItemsCard />
    </div>
  );
}

function DefaultItemsCard() {
  const products = useApi<{
    products: { id: string; name: string; kind: string; active: boolean }[];
  }>("/api/admin/menu/products?status=selling");
  const saved = useApi<{ items: DefaultItem[] }>("/api/admin/default-items");
  const [draft, setDraft] = useState<DefaultItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const items = draft ?? saved.data?.items ?? [];
  const options = (products.data?.products ?? []).filter((p) => p.kind === "NORMAL");
  const update = (i: number, patch: Partial<DefaultItem>) =>
    setDraft(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save() {
    setBusy(true);
    try {
      await apiFetch("/api/admin/default-items", { method: "PUT", body: { items } });
      toast.success("Đã lưu món tự thêm");
      setDraft(null);
      saved.reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="pb-5">
      <CardHeader
        title="Món tự thêm khi mở đơn"
        description="Ví dụ khăn lạnh, trà đá: mở bàn là có sẵn trong đơn, xóa được nếu khách không dùng."
        actions={
          <Button
            variant="primary"
            size="sm"
            disabled={!draft}
            loading={busy}
            onClick={() => void save()}
          >
            Lưu danh sách
          </Button>
        }
      />
      <div className="mt-4 flex flex-col gap-3 px-5">
        {items.map((it, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-[12px] border border-line-soft p-3">
            <div className="grid grid-cols-[1fr_90px_40px] gap-2">
              <Select
                value={it.productId}
                onChange={(e) => update(i, { productId: e.target.value })}
              >
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Input
                inputMode="decimal"
                value={String(it.quantity)}
                onChange={(e) =>
                  update(i, { quantity: Number(e.target.value.replace(",", ".")) || 1 })
                }
              />
              <button
                type="button"
                aria-label="Bỏ món"
                className="flex items-center justify-center rounded-[10px] text-subtle hover:bg-sunk"
                onClick={() => setDraft(items.filter((_, j) => j !== i))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Switch
                checked={it.perGuest}
                onChange={(v) => update(i, { perGuest: v })}
                text="Nhân theo số khách"
              />
              <MultiChips
                value={it.orderTypes}
                onChange={(v) => update(i, { orderTypes: v })}
                items={[
                  { value: "DINE_IN", label: "Tại bàn" },
                  { value: "TAKEAWAY", label: "Mang về" },
                ]}
              />
            </div>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={options.length === 0}
          onClick={() =>
            setDraft([
              ...items,
              {
                productId: options[0].id,
                quantity: 1,
                perGuest: true,
                orderTypes: ["DINE_IN"],
                active: true,
              },
            ])
          }
        >
          <Plus size={15} /> Thêm món
        </Button>
      </div>
    </Card>
  );
}
