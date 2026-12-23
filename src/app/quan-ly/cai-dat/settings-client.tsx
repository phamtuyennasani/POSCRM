"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { TimeInput } from "@/components/ui/time-input";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useUnsaved } from "@/lib/client/branch-scope";
import type { SettingsMap } from "@/modules/settings/registry";
import { businessDay } from "@/lib/business-day";
import { formatDayKey } from "@/lib/format";
import { OrderingTab } from "./ordering-tab";
import { ReasonsTab } from "./reasons-tab";
import { TaxTab } from "./tax-tab";
import { PaymentTab } from "./payment-tab";
import { ReportsTab } from "./reports-tab";

type Tab = "store" | "ordering" | "tax" | "payment" | "reasons" | "reports" | "devices";

/** Tên thẻ trên địa chỉ trang (?tab=...). */
const TAB_PARAM: Record<Tab, string> = {
  store: "cua-hang",
  ordering: "goi-mon",
  tax: "thue",
  payment: "thanh-toan",
  reasons: "ly-do",
  reports: "bao-cao",
  devices: "thiet-bi",
};

export function SettingsClient({ initial, tab: opened }: { initial: SettingsMap; tab?: string }) {
  const router = useRouter();
  const apiFetch = useBranchApi();
  const [tab, setTab] = useState<Tab>(
    () => (Object.keys(TAB_PARAM) as Tab[]).find((t) => TAB_PARAM[t] === opened) ?? "store",
  );
  const [s, setS] = useState<SettingsMap>(initial);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(initial), [s, initial]);
  useUnsaved(dirty);
  const set = <K extends keyof SettingsMap>(k: K, v: SettingsMap[K]) =>
    setS((old) => ({ ...old, [k]: v }));

  // Ghi thẻ đang mở vào địa chỉ để đổi chi nhánh xong vẫn ở đúng thẻ đó
  function openTab(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", TAB_PARAM[next]);
    window.history.replaceState(null, "", url);
  }

  async function save() {
    setBusy(true);
    try {
      const changes: Record<string, unknown> = {};
      for (const k of Object.keys(s) as (keyof SettingsMap)[])
        if (JSON.stringify(s[k]) !== JSON.stringify(initial[k])) changes[k] = s[k];
      await apiFetch("/api/admin/settings", { method: "PUT", body: changes });
      toast.success("Đã lưu cài đặt", "Thay đổi đã ghi vào nhật ký thao tác.");
      router.refresh();
    } catch (e) {
      toast.error("Không lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function onLogo(file: File | undefined) {
    if (!file) return;
    if (file.size > 150_000) {
      toast.error(
        "Ảnh quá lớn",
        "Chọn ảnh logo dưới 150 KB (nên là ảnh đen trắng, rộng khoảng 300 điểm).",
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => set("store.logo", String(reader.result));
    reader.readAsDataURL(file);
  }

  // Ví dụ minh họa: 01:30 sáng ngày mai thuộc ngày bán hàng nào
  const example = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(1, 30, 0, 0);
    try {
      return { at: d, day: businessDay(d, s["day.cutoff"], s["day.timezone"]) };
    } catch {
      return null;
    }
  }, [s]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Hệ thống", "Cài đặt chung"]}
        title="Cài đặt chung"
        description="Đổi cài đặt được ghi vào nhật ký thao tác"
        actions={
          <Button variant="primary" disabled={!dirty} loading={busy} onClick={save}>
            Lưu
          </Button>
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={openTab}
        items={[
          { value: "store", label: "Cửa hàng" },
          { value: "ordering", label: "Gọi món, bếp" },
          { value: "tax", label: "Thuế, thu khác" },
          { value: "payment", label: "Thanh toán" },
          { value: "reasons", label: "Danh mục lý do" },
          { value: "reports", label: "Báo cáo" },
          { value: "devices", label: "Đăng nhập, thiết bị" },
        ]}
      />
      {tab === "store" ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card className="pb-5">
            <CardHeader
              title="Thông tin cửa hàng"
              description="Dùng cho hóa đơn, hóa đơn điện tử và trang cho khách."
            />
            <div className="grid gap-3 px-5 pt-4 sm:grid-cols-2">
              <Field label="Tên quán">
                <Input
                  value={s["store.name"]}
                  onChange={(e) => set("store.name", e.target.value)}
                  placeholder="Tên quán in trên hóa đơn"
                />
              </Field>
              <Field label="Số điện thoại">
                <Input
                  value={s["store.phone"]}
                  onChange={(e) => set("store.phone", e.target.value)}
                  placeholder="Số điện thoại"
                  inputMode="tel"
                />
              </Field>
              <Field label="Địa chỉ">
                <Input
                  value={s["store.address"]}
                  onChange={(e) => set("store.address", e.target.value)}
                  placeholder="Địa chỉ kinh doanh"
                />
              </Field>
              <Field label="Mã số thuế">
                <Input
                  value={s["store.taxCode"]}
                  onChange={(e) => set("store.taxCode", e.target.value)}
                  placeholder="Mã số thuế"
                  inputMode="numeric"
                />
              </Field>
            </div>
            <div className="mt-4 flex items-center gap-4 px-5">
              <div className="flex-1">
                <div className="text-sm font-semibold">Logo</div>
                <div className="text-xs text-subtle">In trên hóa đơn và hiện ở trang cho khách</div>
              </div>
              {s["store.logo"] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={s["store.logo"]}
                  alt="Logo quán"
                  className="h-12 w-12 rounded-ctl border border-line object-contain"
                />
              ) : null}
              {s["store.logo"] ? (
                <Button variant="ghost" onClick={() => set("store.logo", "")}>
                  Bỏ logo
                </Button>
              ) : null}
              <Button onClick={() => fileRef.current?.click()}>Tải logo</Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml"
                hidden
                onChange={(e) => onLogo(e.target.files?.[0])}
              />
            </div>
          </Card>
          <Card className="h-fit pb-5">
            <CardHeader title="Ngày bán hàng" />
            <div className="grid gap-3 px-5 pt-4 sm:grid-cols-2">
              <Field
                label="Giờ cắt ngày"
                hint={`Đơn trước ${s["day.cutoff"]} tính vào ngày hôm trước`}
              >
                <TimeInput
                  required
                  value={s["day.cutoff"]}
                  onChange={(v) => v && set("day.cutoff", v)}
                />
              </Field>
              <Field label="Múi giờ">
                <Select
                  value={s["day.timezone"]}
                  onChange={(e) => set("day.timezone", e.target.value)}
                >
                  <option value="Asia/Ho_Chi_Minh">Giờ Việt Nam (UTC+7)</option>
                </Select>
              </Field>
            </div>
            {example ? (
              <Notice tone="blue" className="mx-5 mt-4">
                Ví dụ: đơn thanh toán lúc 01:30 ngày {example.at.getDate()}/
                {example.at.getMonth() + 1} thuộc ngày bán hàng {formatDayKey(example.day)}, nên báo
                cáo cuối ngày và kết ca khớp nhau.
              </Notice>
            ) : null}
          </Card>
        </div>
      ) : tab === "devices" ? (
        <Card className="pb-5">
          <CardHeader
            title="Đăng nhập"
            description="Áp dụng cho mọi nhân viên đăng nhập bằng PIN."
          />
          <div className="grid gap-3 px-5 pt-4 sm:grid-cols-2">
            <Field label="Số lần nhập sai trước khi khóa tạm">
              <Input
                type="number"
                min={3}
                max={20}
                value={s["auth.maxFailedAttempts"]}
                onChange={(e) => set("auth.maxFailedAttempts", Number(e.target.value))}
              />
            </Field>
            <Field label="Số phút khóa tạm">
              <Input
                type="number"
                min={1}
                max={240}
                value={s["auth.lockMinutes"]}
                onChange={(e) => set("auth.lockMinutes", Number(e.target.value))}
              />
            </Field>
            <Field
              label="Phiên đăng nhập kéo dài (giờ)"
              hint="Không dùng quá thời gian này thì phải đăng nhập lại"
            >
              <Input
                type="number"
                min={1}
                max={720}
                value={s["auth.sessionHours"]}
                onChange={(e) => set("auth.sessionHours", Number(e.target.value))}
              />
            </Field>
            <Field label="Tự khóa màn hình thu ngân sau (phút)" hint="0 là không tự khóa">
              <Input
                type="number"
                min={0}
                max={240}
                value={s["auth.idleLockMinutes"]}
                onChange={(e) => set("auth.idleLockMinutes", Number(e.target.value))}
              />
            </Field>
          </div>
        </Card>
      ) : tab === "ordering" ? (
        <OrderingTab s={s} set={set} />
      ) : tab === "tax" ? (
        <TaxTab s={s} set={set} />
      ) : tab === "reasons" ? (
        <ReasonsTab />
      ) : tab === "reports" ? (
        <ReportsTab s={s} set={set} />
      ) : (
        <PaymentTab s={s} set={set} />
      )}
    </div>
  );
}
