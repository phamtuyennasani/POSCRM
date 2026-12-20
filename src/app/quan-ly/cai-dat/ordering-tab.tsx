"use client";

import { useState } from "react";
import {
  MonitorCheck,
  MonitorOff,
  Plus,
  Printer,
  PrinterX,
  Trash2,
  type LucideIcon,
} from "lucide-react";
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

function KitchenSwitch({
  icon: Icon,
  title,
  label,
  hint,
  enabled,
  onChange,
}: {
  icon: LucideIcon;
  title: string;
  label?: string;
  hint: string;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 p-4 sm:gap-4 sm:p-5">
      <span
        className={`hidden size-11 shrink-0 place-items-center rounded-xl sm:grid ${enabled ? "bg-brand-50 text-brand-700" : "bg-sunk text-muted"}`}
      >
        <Icon size={22} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-3">
          <span className="text-base font-semibold">{title}</span>
          <span className="flex shrink-0 items-center gap-2.5">
            <span
              aria-hidden
              className={`hidden text-sm font-semibold sm:block ${enabled ? "text-brand-700" : "text-muted"}`}
            >
              {enabled ? "Bật" : "Tắt"}
            </span>
            <Switch label={label ?? title} checked={enabled} onChange={onChange} />
          </span>
        </span>
        <span className="mt-1.5 block text-sm leading-5 text-subtle">{hint}</span>
      </span>
    </label>
  );
}

// Tab "Gọi món, bếp" (1A.4.8, 1A.4.9, 1A.4.14, 1A.4.20, 1A.4.21, 1B.1.9)
export function OrderingTab({
  s,
  set,
}: {
  s: SettingsMap;
  set: <K extends keyof SettingsMap>(k: K, v: SettingsMap[K]) => void;
}) {
  const enabled = s["kitchen.screenEnabled"];
  const printing = s["kitchen.printEnabled"];
  const notify = enabled || printing;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Card className="grid divide-y divide-line lg:grid-cols-2 lg:divide-x lg:divide-y-0 xl:col-span-2">
        <KitchenSwitch
          icon={enabled ? MonitorCheck : MonitorOff}
          title="Màn hình bếp"
          label="Dùng màn hình bếp"
          hint={
            enabled
              ? "Bếp nhận món và cập nhật tiến độ trên màn hình. Thu ngân thấy ngay khi món đã xong."
              : "Thu ngân chốt món và xác nhận đã mang ra ngay trên POS."
          }
          enabled={enabled}
          onChange={(v) => set("kitchen.screenEnabled", v)}
        />
        <KitchenSwitch
          icon={printing ? Printer : PrinterX}
          title="In phiếu bếp toàn quán"
          hint={
            printing
              ? "In phiếu gọi món, hủy món, nhắc bếp và báo chuyển bàn theo cấu hình từng khu."
              : "Giữ nguyên máy và số bản của từng khu. Hóa đơn và tạm tính vẫn in bình thường."
          }
          enabled={printing}
          onChange={(v) => set("kitchen.printEnabled", v)}
        />
      </Card>
      <Card className="pb-5">
        <CardHeader
          title={
            enabled ? "Gọi món và gửi bếp" : printing ? "Gọi món và in phiếu" : "Gọi món tại quầy"
          }
        />
        <div className="mt-4 flex flex-col gap-4 px-5">
          <Switch
            checked={s["order.newItemsFirst"]}
            onChange={(v) => set("order.newItemsFirst", v)}
            text="Hiện món mới gọi ở đầu đơn"
          />
          <Switch
            checked={s["order.autoSendOnProvisional"]}
            onChange={(v) => set("order.autoSendOnProvisional", v)}
            text={
              enabled
                ? "Tự gửi món nháp xuống bếp khi in tạm tính"
                : "Tự chốt món nháp khi in tạm tính"
            }
          />
          <Switch
            checked={s["order.autoSendOnPayment"]}
            onChange={(v) => set("order.autoSendOnPayment", v)}
            text={
              enabled
                ? "Tự gửi món nháp xuống bếp khi thanh toán"
                : "Tự chốt món nháp khi thanh toán"
            }
          />
          <Switch
            checked={s["kitchen.splitCombo"]}
            onChange={(v) => set("kitchen.splitCombo", v)}
            text="Chia món trong combo theo khu chế biến của từng món"
          />
          <Switch
            disabled={!notify}
            checked={notify && s["kitchen.tableNotice"]}
            onChange={(v) => set("kitchen.tableNotice", v)}
            text="Mặc định báo bếp khi chuyển, ghép hoặc tách bàn"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Nhắc món làm lâu sau (phút)"
              hint={enabled ? "0 là không nhắc" : "Màn hình bếp đang tắt"}
            >
              <Input
                type="number"
                min={0}
                max={240}
                disabled={!enabled}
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
