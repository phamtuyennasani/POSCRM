"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { MultiChips } from "@/components/ui/chips";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { formatDayKey, formatMoney } from "@/lib/format";
import { TAX_RATE_LABELS, TAX_RATE_CODES, type TaxRateCodeValue } from "@/modules/menu/labels";
import { adjustmentText } from "@/modules/orders/adjustment-text";
import type { SettingsMap } from "@/modules/settings/registry";

type Set = <K extends keyof SettingsMap>(k: K, v: SettingsMap[K]) => void;

interface Surcharge {
  id: string;
  name: string;
  type: "PERCENT" | "AMOUNT";
  value: number;
  taxRate: TaxRateCodeValue;
  autoApply: boolean;
  orderTypes: string[];
  areaIds: string[];
  active: boolean;
}

interface Summary {
  counts: Record<"DEFAULT" | "ALCOHOL" | "R10" | "R8" | "R5" | "R0" | "EXEMPT", number>;
  areas: { id: string; name: string; active: boolean }[];
}

const RATES = [1000, 800, 500, 0];
const pct = (bp: number) => `${bp / 100}%`;
const ORDER_TYPES = [
  { value: "DINE_IN", label: "Tại bàn" },
  { value: "TAKEAWAY", label: "Mang về" },
  { value: "DELIVERY", label: "Giao đi" },
];
const ROUNDING = [0, 100, 500, 1000, 2000, 5000, 10000];

// Thẻ "Thuế, thu khác" (1B.2.4 đến 1B.2.7): phương pháp tính thuế, giá đã gồm thuế, thuế suất chung
// kèm ngày tự đổi, làm tròn, hạn mức giảm giá của thu ngân, các khoản thu khác.
export function TaxTab({ s, set }: { s: SettingsMap; set: Set }) {
  const { data: summary } = useApi<Summary>("/api/admin/tax-summary");
  const autoSwitch = s["tax.switchDay"] !== "";
  const direct = s["tax.method"] === "DIRECT";
  const c = summary?.counts;
  const other = c ? c.R10 + c.R8 + c.R5 + c.R0 + c.EXEMPT : 0;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Card className="pb-5">
        <CardHeader title="Thuế GTGT" description="Lưu bằng nút Lưu ở trên cùng." />
        <div className="mt-4 grid gap-4 px-5 sm:grid-cols-2">
          <Field
            label="Phương pháp tính thuế"
            hint={
              direct
                ? "Hộ kinh doanh thường dùng; hóa đơn không tách thuế. Hỏi kế toán trước khi đổi"
                : "Công ty thường dùng; hóa đơn tách tiền thuế. Hỏi kế toán trước khi đổi"
            }
          >
            <Select
              value={s["tax.method"]}
              onChange={(e) => set("tax.method", e.target.value as "DIRECT" | "DEDUCTION")}
            >
              <option value="DEDUCTION">Khấu trừ</option>
              <option value="DIRECT">Trực tiếp</option>
            </Select>
          </Field>
          <Field
            label="Giá bán"
            hint={
              direct
                ? "Phương pháp trực tiếp: giá bán là giá cuối"
                : s["tax.pricesIncludeTax"]
                  ? "Hóa đơn tách giá chưa thuế và tiền thuế"
                  : "Tiền thuế cộng thêm vào tổng khi thanh toán"
            }
          >
            <Select
              disabled={direct}
              value={s["tax.pricesIncludeTax"] ? "1" : "0"}
              onChange={(e) => set("tax.pricesIncludeTax", e.target.value === "1")}
            >
              <option value="1">Đã gồm thuế</option>
              <option value="0">Chưa gồm thuế, cộng thêm</option>
            </Select>
          </Field>
          <Field label="Thuế suất chung" hint="Món đặt “theo cài đặt chung” lấy mức này">
            <Select
              value={s["tax.defaultRate"]}
              onChange={(e) => set("tax.defaultRate", Number(e.target.value))}
            >
              {RATES.map((r) => (
                <option key={r} value={r}>
                  {pct(r)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Làm tròn tổng tiền" hint="Số tiền làm tròn lưu riêng trên từng hóa đơn">
            <Select
              value={s["rounding.step"]}
              onChange={(e) => set("rounding.step", Number(e.target.value))}
            >
              {ROUNDING.map((r) => (
                <option key={r} value={r}>
                  {r ? `Tới ${formatMoney(r)}đ` : "Không làm tròn"}
                </option>
              ))}
            </Select>
          </Field>
          {s["rounding.step"] > 1 ? (
            <Field label="Cách làm tròn">
              <Select
                value={s["rounding.mode"]}
                onChange={(e) => set("rounding.mode", e.target.value as "nearest" | "up" | "down")}
              >
                <option value="nearest">Gần nhất (nửa bước trở lên thì làm tròn lên)</option>
                <option value="up">Luôn làm tròn lên</option>
                <option value="down">Luôn làm tròn xuống</option>
              </Select>
            </Field>
          ) : null}
        </div>
      </Card>

      <Card className="pb-5">
        <CardHeader
          title="Thuế suất theo nhóm món"
          description="Thu ngân thấy thuế tách theo từng thuế suất; hóa đơn đã lập giữ thuế suất lúc bán."
        />
        <div className="mt-3 overflow-x-auto px-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line-soft text-left text-xs text-subtle">
                <th className="py-2 pr-3 font-semibold">Nhóm</th>
                <th className="py-2 pr-3 font-semibold">Thuế suất</th>
                <th className="py-2 pr-3 font-semibold">Áp dụng cho</th>
                <th className="py-2 font-semibold">Số món</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line-soft">
                <td className="py-2.5 pr-3 font-semibold">Mặc định</td>
                <td className="py-2.5 pr-3">
                  <b>{pct(s["tax.defaultRate"])}</b>
                  {autoSwitch ? (
                    <div className="text-xs text-subtle">
                      {pct(s["tax.rateAfter"])} từ {formatDayKey(s["tax.switchDay"])}
                    </div>
                  ) : null}
                </td>
                <td className="py-2.5 pr-3 text-ink-2">
                  Món ăn, đồ uống không cồn; thu khác đặt theo cài đặt chung
                </td>
                <td className="py-2.5">
                  <Link href="/quan-ly/mon" className="font-semibold text-brand-700">
                    {c ? `${c.DEFAULT} món` : "…"}
                  </Link>
                </td>
              </tr>
              <tr className="border-b border-line-soft">
                <td className="py-2.5 pr-3 font-semibold">Bia, rượu, thuốc lá</td>
                <td className="py-2.5 pr-3 font-bold">10%</td>
                <td className="py-2.5 pr-3 text-ink-2">Luôn 10%, không được giảm thuế</td>
                <td className="py-2.5">
                  <Link href="/quan-ly/mon" className="font-semibold text-brand-700">
                    {c ? `${c.ALCOHOL} món` : "…"}
                  </Link>
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3 font-semibold">Mức riêng</td>
                <td className="py-2.5 pr-3">10% · 8% · 5% · 0% · không chịu thuế</td>
                <td className="py-2.5 pr-3 text-ink-2">
                  Đặt ở trang Sửa món khi kế toán xác nhận
                  {c && other ? (
                    <div className="text-xs text-subtle">
                      {(["R10", "R8", "R5", "R0", "EXEMPT"] as const)
                        .filter((k) => c[k])
                        .map((k) => `${TAX_RATE_LABELS[k]}: ${c[k]}`)
                        .join(" · ")}
                    </div>
                  ) : null}
                </td>
                <td className="py-2.5">{c ? `${other} món` : "…"}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-col gap-3 px-5">
          <Switch
            checked={autoSwitch}
            onChange={(v) => set("tax.switchDay", v ? "2027-01-01" : "")}
            text="Tự đổi thuế suất chung vào một ngày"
          />
          {autoSwitch ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Từ ngày">
                <Input
                  type="date"
                  value={s["tax.switchDay"]}
                  onChange={(e) => e.target.value && set("tax.switchDay", e.target.value)}
                />
              </Field>
              <Field label="Thuế suất chung mới">
                <Select
                  value={s["tax.rateAfter"]}
                  onChange={(e) => set("tax.rateAfter", Number(e.target.value))}
                >
                  {RATES.map((r) => (
                    <option key={r} value={r}>
                      {pct(r)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
          <Notice tone="blue">
            Mức 8% là mức giảm 2% theo Nghị quyết 204/2025/QH15 và Nghị định 174/2025/NĐ-CP, áp dụng
            đến hết 31/12/2026. Nếu Nhà nước gia hạn mức giảm thì chỉ cần sửa ngày ở đây. Đơn mở
            trước ngày đổi giữ thuế suất cũ.
          </Notice>
        </div>
      </Card>

      <SurchargesCard areas={summary?.areas ?? []} />

      <Card className="pb-5">
        <CardHeader
          title="Hạn mức giảm giá của thu ngân"
          description="Người có quyền giảm giá ở mức “cần PIN quản lý” tự giảm được tới mức này; quá mức thì quản lý nhập PIN. Để 0 là lần nào cũng cần PIN."
        />
        <div className="mt-4 grid gap-4 px-5 sm:grid-cols-2">
          <Field label="Giảm giá món tới (%)">
            <Input
              type="number"
              min={0}
              max={100}
              value={s["discount.itemPercent"]}
              onChange={(e) => set("discount.itemPercent", clamp(e.target.value, 100))}
            />
          </Field>
          <Field label="Giảm giá món tới (số tiền)">
            <MoneyInput
              value={s["discount.itemAmount"]}
              onChange={(v) => set("discount.itemAmount", v ?? 0)}
            />
          </Field>
          <Field label="Giảm giá cả đơn tới (%)">
            <Input
              type="number"
              min={0}
              max={100}
              value={s["discount.orderPercent"]}
              onChange={(e) => set("discount.orderPercent", clamp(e.target.value, 100))}
            />
          </Field>
          <Field label="Giảm giá cả đơn tới (số tiền)">
            <MoneyInput
              value={s["discount.orderAmount"]}
              onChange={(v) => set("discount.orderAmount", v ?? 0)}
            />
          </Field>
        </div>
        <p className="mt-3 px-5 text-[13px] text-subtle">
          Giảm theo % so với hạn mức %, giảm theo số tiền so với hạn mức tiền. Lý do giảm giá sửa ở
          thẻ Danh mục lý do.
        </p>
      </Card>
    </div>
  );
}

function clamp(v: string, max: number) {
  const n = Math.round(Number(v) || 0);
  return Math.min(max, Math.max(0, n));
}

type Draft = Omit<Surcharge, "id"> & { id?: string };

function SurchargesCard({ areas }: { areas: Summary["areas"] }) {
  const { data, reload } = useApi<{ surcharges: Surcharge[] }>("/api/admin/surcharges");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const list = data?.surcharges ?? [];
  const areaName = (id: string) => areas.find((a) => a.id === id)?.name ?? "?";

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const { id, ...body } = draft;
      await apiFetch(id ? `/api/admin/surcharges/${id}` : "/api/admin/surcharges", {
        method: id ? "PUT" : "POST",
        body,
      });
      toast.success("Đã lưu khoản thu", "Đơn mở sau đây sẽ áp theo cách mới.");
      setDraft(null);
      reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/surcharges/${id}`, { method: "DELETE" });
      toast.success("Đã xóa khoản thu", "Các đơn đã áp vẫn giữ nguyên.");
      setDraft(null);
      setConfirmDelete(false);
      reload();
    } catch (e) {
      toast.error("Chưa xóa được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(r: Surcharge, active: boolean) {
    try {
      const { id, ...rest } = r;
      await apiFetch(`/api/admin/surcharges/${id}`, { method: "PUT", body: { ...rest, active } });
      reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    }
  }

  return (
    <Card className="pb-5 xl:col-span-2">
      <CardHeader
        title="Thu khác"
        description="Phí phục vụ, phụ thu lễ Tết, phí đóng gói... Mỗi khoản có cách tính và thuế suất riêng; lưu ngay khi bấm Lưu trong hộp sửa."
        actions={
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setDraft({
                name: "",
                type: "PERCENT",
                value: 500,
                taxRate: "DEFAULT",
                autoApply: true,
                orderTypes: ["DINE_IN"],
                areaIds: [],
                active: true,
              })
            }
            data-testid="them-thu-khac"
          >
            + Thêm khoản
          </Button>
        }
      />
      <div className="mt-3 overflow-x-auto px-5">
        {list.length === 0 ? (
          <Empty title="Chưa có khoản thu khác">
            Thêm phí phục vụ nếu quán thu, ví dụ 5% cho đơn tại bàn.
          </Empty>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line-soft text-left text-xs text-subtle">
                <th className="py-2 pr-3 font-semibold">Khoản</th>
                <th className="py-2 pr-3 font-semibold">Cách tính</th>
                <th className="py-2 pr-3 font-semibold">Tự áp dụng</th>
                <th className="py-2 pr-3 font-semibold">Thuế suất</th>
                <th className="py-2 font-semibold">Đang dùng</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-b border-line-soft last:border-0">
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      className="font-semibold text-brand-700 hover:underline"
                      onClick={() => setDraft({ ...r })}
                    >
                      {r.name}
                    </button>
                  </td>
                  <td className="num py-2.5 pr-3">
                    {adjustmentText(r.type, r.value)}
                    {r.type === "PERCENT" ? " tiền hàng" : " mỗi đơn"}
                  </td>
                  <td className="py-2.5 pr-3">
                    {r.autoApply ? (
                      <>
                        {r.orderTypes
                          .map((t) => ORDER_TYPES.find((x) => x.value === t)?.label ?? t)
                          .join(", ")}
                        {r.areaIds.length ? (
                          <span className="text-subtle">
                            {" "}
                            · {r.areaIds.map(areaName).join(", ")}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <Badge>Thu ngân bật tay</Badge>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">{TAX_RATE_LABELS[r.taxRate]}</td>
                  <td className="py-2.5">
                    <Switch
                      checked={r.active}
                      onChange={(v) => void toggle(r, v)}
                      label={`${r.active ? "Ngừng" : "Dùng"} ${r.name}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Dialog
        open={!!draft}
        onClose={() => {
          setDraft(null);
          setConfirmDelete(false);
        }}
        title={draft?.id ? `Sửa ${draft.name}` : "Thêm khoản thu khác"}
        footer={
          <>
            {draft?.id ? (
              <Button
                variant="danger"
                className="mr-auto"
                loading={busy}
                onClick={() => (confirmDelete ? void remove(draft.id!) : setConfirmDelete(true))}
              >
                {confirmDelete ? "Bấm lần nữa để xóa" : "Xóa khoản"}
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
            <Field label="Tên khoản" required>
              <Input
                autoFocus
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Ví dụ: Phí phục vụ"
                maxLength={100}
              />
            </Field>
            <Field label="Cách tính">
              <div className="flex flex-wrap items-center gap-2">
                <Pills
                  value={draft.type}
                  onChange={(t) =>
                    setDraft({ ...draft, type: t, value: t === "PERCENT" ? 500 : 5000 })
                  }
                  items={[
                    { value: "PERCENT", label: "% tiền hàng" },
                    { value: "AMOUNT", label: "Số tiền mỗi đơn" },
                  ]}
                />
                <div className="w-36">
                  {draft.type === "PERCENT" ? (
                    <PercentInput
                      value={draft.value}
                      onChange={(v) => setDraft({ ...draft, value: v })}
                      aria-label="Phần trăm"
                    />
                  ) : (
                    <MoneyInput
                      value={draft.value}
                      onChange={(v) => setDraft({ ...draft, value: v ?? 0 })}
                      aria-label="Số tiền"
                    />
                  )}
                </div>
              </div>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Thuế suất của khoản">
                <Select
                  value={draft.taxRate}
                  onChange={(e) =>
                    setDraft({ ...draft, taxRate: e.target.value as TaxRateCodeValue })
                  }
                >
                  {TAX_RATE_CODES.map((k) => (
                    <option key={k} value={k}>
                      {TAX_RATE_LABELS[k]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Switch
              checked={draft.autoApply}
              onChange={(v) => setDraft({ ...draft, autoApply: v })}
              text="Tự áp dụng khi mở đơn (tắt: thu ngân bật tay trên từng đơn)"
            />
            {draft.autoApply ? (
              <>
                <Field label="Cho loại đơn">
                  <MultiChips
                    value={draft.orderTypes}
                    onChange={(v) => setDraft({ ...draft, orderTypes: v })}
                    items={ORDER_TYPES}
                  />
                </Field>
                <Field label="Chỉ ở khu vực" hint="Không chọn khu nào là áp cho mọi khu">
                  <MultiChips
                    value={draft.areaIds}
                    onChange={(v) => setDraft({ ...draft, areaIds: v })}
                    items={areas
                      .filter((a) => a.active || draft.areaIds.includes(a.id))
                      .map((a) => ({ value: a.id, label: a.name }))}
                    empty="Quán chưa có khu vực"
                  />
                </Field>
              </>
            ) : null}
            <Switch
              checked={draft.active}
              onChange={(v) => setDraft({ ...draft, active: v })}
              text="Đang dùng"
            />
            <p className="text-[13px] text-subtle">
              Đơn chụp lại tên, cách tính và thuế suất lúc áp; sửa khoản ở đây không đổi các đơn đã
              áp.
            </p>
          </div>
        ) : null}
      </Dialog>
    </Card>
  );
}
