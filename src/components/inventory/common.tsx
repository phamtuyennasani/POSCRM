"use client";
import { DateInput } from "@/components/admin/date-input";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Stat, Notice } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { toMilli } from "@/lib/quantity";
import { cn } from "@/lib/cn";
import type { Dashboard } from "@/modules/inventory/reports";
export type Data = Dashboard;
export type Material = Dashboard["ingredients"][number];
export { Grid, Find, Chip, Tag, Pick } from "@/components/crm/common";
export {
  formatMoney as money,
  formatVnd as vnd,
  formatQty as qty,
  formatSigned as signed,
} from "@/lib/format";
export { labels } from "@/modules/inventory/schemas";
export const url = "/api/admin/inventory";
export function useCommand() {
  const router = useRouter();
  const [refreshing, start] = useTransition();
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const prior = useRef<{ key: string; body: string } | null>(null);
  async function save(body: unknown, path = url) {
    if (sending.current || refreshing) return false;
    sending.current = true;
    setPending(true);
    try {
      const text =
        path +
        JSON.stringify(
          body instanceof FormData
            ? Array.from(body.values(), (v) =>
                typeof v === "string" ? v : [v.name, v.size, v.lastModified],
              )
            : body,
        );
      if (prior.current?.body !== text) prior.current = { body: text, key: newKey("stock") };
      await apiFetch(path, { method: "POST", body, idempotencyKey: prior.current.key });
      prior.current = null;
      start(() => router.refresh());
      toast.success("Đã lưu");
      return true;
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
      return false;
    } finally {
      setPending(false);
      sending.current = false;
    }
  }
  return { save, busy: pending || refreshing };
}
export function Modal({
  title,
  close,
  children,
  submit,
  busy,
  label = "Lưu",
  size = "md",
  hint,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  submit: (f: FormData) => Promise<boolean>;
  busy: boolean;
  label?: string;
  size?: "md" | "lg";
  hint?: string;
}) {
  const formId = useId();
  return (
    <Dialog
      open
      onClose={close}
      dismissable={!busy}
      title={title}
      description={hint}
      size={size}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            Đóng
          </Button>
          <Button type="submit" form={formId} loading={busy} variant="primary">
            {label}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="admin-entry space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (await submit(new FormData(e.currentTarget))) close();
          } catch (err) {
            toast.error("Kiểm tra dữ liệu", errorMessage(err));
          }
        }}
      >
        {children}
      </form>
    </Dialog>
  );
}
export function Text({
  label,
  name,
  value,
  numeric,
  optional = false,
  locked = false,
  max,
  placeholder,
}: {
  label: string;
  name: string;
  value?: number | string;
  numeric?: "money" | "qty";
  optional?: boolean;
  locked?: boolean;
  max?: number;
  placeholder?: string;
}) {
  return (
    <Field label={label} required={!optional && !locked}>
      <Input
        className={numeric ? "num text-right" : undefined}
        inputMode={numeric === "money" ? "numeric" : numeric === "qty" ? "decimal" : undefined}
        aria-label={label}
        name={name}
        readOnly={locked}
        defaultValue={value}
        required={!optional}
        placeholder={placeholder}
        type={numeric ? "number" : "text"}
        min={numeric ? 0 : undefined}
        max={max}
        step={numeric === "qty" ? "0.001" : numeric ? 1 : undefined}
      />
    </Field>
  );
}
export function Choice({
  label,
  name,
  items,
  value,
  locked = false,
}: {
  label: string;
  name: string;
  items: { id: string; name: string }[];
  value?: string;
  locked?: boolean;
}) {
  return (
    <Field label={label} required={!locked}>
      <Select aria-label={label} name={name} defaultValue={value} required>
        {items
          .filter((i) => !locked || i.id === value)
          .map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
      </Select>
    </Field>
  );
}
export function dateField(d: Data) {
  return d.access.admin ? (
    <Field label="Ngày chứng từ">
      <DateInput required name="day" defaultValue={d.today} max={d.today} />
    </Field>
  ) : null;
}
export const field = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const milli = (f: FormData, k: string) => toMilli(field(f, k) || "0");
export function Stats({ rows }: { rows: [string, ReactNode, string?][] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {rows.map(([name, v, hint], i) =>
        i === 0 ? (
          <div
            key={name}
            className="ui-stat rounded-card bg-brand-950 px-5 py-4 text-white shadow-lift"
          >
            <div className="stat-label text-[13px] text-white/80">{name}</div>
            <div className="num mt-1 text-2xl font-bold">{v}</div>
            {hint && <div className="stat-note mt-1 text-xs text-white/85">{hint}</div>}
          </div>
        ) : (
          <Stat key={name} label={name} value={v} hint={hint} />
        ),
      )}
    </div>
  );
}
export function Tabs({
  items,
  tab,
  set,
}: {
  items: string[];
  tab: number;
  set: (v: number) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto border-b border-line">
      {items.map((s, i) => (
        <button
          type="button"
          key={s}
          aria-pressed={tab === i}
          className={cn(
            "border-b-2 px-3 py-3 text-sm font-semibold whitespace-nowrap",
            tab === i ? "border-brand-800 text-brand-900" : "border-transparent text-muted",
          )}
          onClick={() => set(i)}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
export function Pending({ d }: { d: Data }) {
  const router = useRouter();
  return d.pending ? (
    <Notice>
      {d.pending} đơn đang chờ trừ kho.{" "}
      <button className="underline" onClick={() => router.refresh()}>
        Cập nhật số liệu
      </button>
    </Notice>
  ) : null;
}
export function Period({ d }: { d: Data }) {
  return (
    <form key={d.from + d.to} className="admin-period flex flex-wrap items-end gap-2">
      <Field label="Từ ngày">
        <DateInput required name="from" defaultValue={d.from} max={d.today} />
      </Field>
      <Field label="Đến ngày">
        <DateInput required name="to" defaultValue={d.to} max={d.today} />
      </Field>
      <Button type="submit">Xem kỳ</Button>
    </form>
  );
}
export function Import({ type, d }: { type: "purchase" | "recipes" | "ingredient"; d: Data }) {
  const [open, setOpen] = useState(false);
  const { save, busy } = useCommand();
  const path = url + "?excel=" + type;
  return (
    <>
      <Button onClick={() => setOpen(true)}>Nhập Excel</Button>
      {open && (
        <Modal
          title="Nhập từ Excel"
          close={() => setOpen(false)}
          busy={busy}
          label="Nhập dữ liệu"
          submit={(f) =>
            save(f, path + (type === "purchase" ? "&supplier=" + field(f, "supplier") : ""))
          }
        >
          <a className="font-semibold text-brand-700 underline" href={path}>
            Tải tệp mẫu và danh mục
          </a>
          {type === "purchase" && <Choice label="Nhà cung cấp" name="supplier" items={d.vendors} />}
          <Field label="Tệp .xlsx · tối đa 300 dòng">
            <Input type="file" accept=".xlsx" name="file" required />
          </Field>
          <Notice>
            {type === "recipes"
              ? "Các món có trong tệp sẽ được thay toàn bộ định lượng. Mỗi nguyên liệu ghi một dòng, dùng đơn vị cơ sở."
              : type === "purchase"
                ? "Dữ liệu được lưu thành phiếu tạm để kiểm tra trước khi nhập kho."
                : "Chỉ thêm nguyên liệu mới, tính giá vốn bình quân. Nhập tồn ban đầu tại Kiểm kho."}
          </Notice>
        </Modal>
      )}
    </>
  );
}
export function Lock({ d }: { d: Data }) {
  const [open, setOpen] = useState(false);
  const { save, busy } = useCommand();
  if (!d.access.admin || !d.access.finance) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>Khóa sổ</Button>
      {open && (
        <Modal
          title="Khóa sổ kho và quỹ"
          close={() => setOpen(false)}
          busy={busy}
          label="Xác nhận khóa sổ"
          submit={(f) => save({ op: "lock", through: field(f, "through") })}
        >
          <Notice>
            Các ngày đã khóa không thể mở lại. Hãy hoàn tất các phiếu tạm trước khi khóa.
          </Notice>
          <Field label="Khóa đến hết ngày">
            <DateInput required name="through" max={d.today} />
          </Field>
        </Modal>
      )}
    </>
  );
}
