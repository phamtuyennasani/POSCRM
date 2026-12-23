"use client";
import { sumBy } from "@/modules/reports/merge";
import {
  useBranchApi,
  useBranchParam,
  useBranchScope,
  useBranchUrl,
} from "@/lib/client/branch-scope";
import { BranchIn, BranchPick } from "@/components/admin/branch-scope";
import { tabClass } from "@/components/ui/tabs";
import { DateInput } from "@/components/admin/date-input";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Stat, Notice } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { toMilli } from "@/lib/quantity";
import type { Combined } from "@/modules/inventory/reports";
export type Data = Combined;
/** Phần của trang chỉ xem tiền: không gửi cả danh mục kho của mọi chi nhánh xuống trình duyệt. */
export type Money = Pick<
  Data,
  "today" | "from" | "to" | "access" | "pending" | "places" | "funds" | "entries"
>;
export type Material = Data["ingredients"][number];
export { Grid, Find, Chip, Tag, Pick } from "@/components/crm/common";
export {
  formatMoney as money,
  formatVnd as vnd,
  formatQty as qty,
  formatSigned as signed,
} from "@/lib/format";
export { labels } from "@/modules/inventory/schemas";
export const url = "/api/admin/inventory";
/**
 * Phần của một chi nhánh trong số liệu gộp. Phiếu và hộp thoại mở cho chi nhánh nào thì chỉ thấy nguyên liệu, quỹ,
 * nhà cung cấp, ngày bán hàng và quyền của nơi đó.
 */
export function only(d: Data, branch: string): Data {
  const place = d.places.find((p) => p.branchId === branch);
  if (!place || d.places.length === 1) return d;
  const at = <T extends { branchId: string }>(rows: T[]) =>
    rows.filter((r) => r.branchId === branch);
  return {
    ...d,
    today: place.today,
    access: place.access,
    pending: place.pending,
    places: [place],
    ingredients: at(d.ingredients),
    targets: at(d.targets),
    vendors: at(d.vendors),
    funds: at(d.funds),
    entries: at(d.entries),
    orders: at(d.orders),
    counts: at(d.counts),
    moves: at(d.moves),
  };
}
/**
 * Cột "Chi nhánh" của bảng gộp, chỉ có khi đang xem nhiều chi nhánh. `cols` chèn tiêu đề vào vị trí `at` và đẩy
 * các cột số phía sau sang phải; dòng nào cũng phải thêm ô `<BranchName>` ở đúng vị trí đó.
 */
export function useBranchColumn() {
  const { all, options } = useBranchScope();
  const wide = all && options.length > 1;
  const cols = (labels: string[], numeric: number[] = [], at = 1) =>
    wide
      ? {
          labels: [...labels.slice(0, at), "Chi nhánh", ...labels.slice(at)],
          numeric: numeric.map((n) => (n >= at ? n + 1 : n)),
        }
      : { labels, numeric };
  return { wide, cols };
}
/** Nút thêm, lập phiếu của các trang kho, quỹ: đang xem gộp thì hỏi chi nhánh, nơi chưa được cấp quyền thì báo ngay. */
export function PickPlace({
  d,
  onPick,
  ...rest
}: Parameters<typeof BranchPick>[0] & { d: Pick<Data, "places"> }) {
  return (
    <BranchPick
      {...rest}
      onPick={(branch) => {
        if (!branch || d.places.some((p) => p.branchId === branch)) onPick(branch);
        else toast.error("Chưa mở được", "Bạn chưa được cấp quyền làm việc này ở chi nhánh đó.");
      }}
    />
  );
}
/**
 * Xem gộp thì nguyên liệu, nhà cung cấp trùng tên ở nhiều chi nhánh là một dòng, các cột số cộng lại (quyết định
 * 152). `parts` là các dòng gốc của từng nơi.
 */
export function pooled<T extends object>(rows: T[], key: (row: T) => string) {
  const parts = new Map<string, T[]>();
  for (const row of rows) parts.set(key(row), [...(parts.get(key(row)) ?? []), row]);
  return sumBy(rows, key).map((row) => ({ ...row, parts: parts.get(key(row))! }));
}
/** Cùng tên, cùng đơn vị là cùng một nguyên liệu. */
export const sameMaterial = (i: { name: string; unit: string }) =>
  i.name.trim().toLowerCase() + "\u0000" + i.unit.trim().toLowerCase();
/** Dòng ghi chú khóa sổ ở đầu trang: một chi nhánh thì ghi ngày, xem gộp thì đếm số nơi đã khóa. */
export function lockNote(d: Pick<Data, "places">, lead: string) {
  const locked = d.places.filter((p) => p.locked);
  if (!locked.length) return undefined;
  return d.places.length === 1
    ? lead + " đến hết " + locked[0].locked
    : lead + " ở " + locked.length + "/" + d.places.length + " chi nhánh";
}
export function useCommand() {
  const router = useRouter();
  const apiFetch = useBranchApi();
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
        // Khóa theo vị trí: xem gộp thì hai chi nhánh có thể có quỹ trùng tên
        i === 0 ? (
          <div
            key={i}
            className="ui-stat rounded-card bg-brand-950 px-5 py-4 text-white shadow-lift"
          >
            <div className="stat-label text-[13px] text-white/80">{name}</div>
            <div className="num mt-1 text-2xl font-bold">{v}</div>
            {hint && <div className="stat-note mt-1 text-xs text-white/85">{hint}</div>}
          </div>
        ) : (
          <Stat key={i} label={name} value={v} hint={hint} />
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
    <div className="flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]">
      {items.map((s, i) => (
        <button
          type="button"
          key={s}
          aria-pressed={tab === i}
          className={tabClass(tab === i)}
          onClick={() => set(i)}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
export function Pending({ d }: { d: Pick<Data, "pending"> }) {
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
export function Period({ d }: { d: Pick<Data, "from" | "to" | "today"> }) {
  // Gửi biểu mẫu là thay cả chuỗi truy vấn, nên phải mang theo phạm vi đang xem
  const cn = useBranchParam();
  return (
    <form key={d.from + d.to} className="admin-period flex flex-wrap items-end gap-2">
      {cn && <input type="hidden" name="cn" value={cn} />}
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
  const [branch, setBranch] = useState<string | null>(null);
  return (
    <>
      <PickPlace d={d} ask="Nhập vào chi nhánh nào?" onPick={setBranch}>
        Nhập Excel
      </PickPlace>
      {branch !== null && (
        <BranchIn branch={branch}>
          <ImportDialog type={type} d={only(d, branch)} close={() => setBranch(null)} />
        </BranchIn>
      )}
    </>
  );
}
function ImportDialog({
  type,
  d,
  close,
}: {
  type: "purchase" | "recipes" | "ingredient";
  d: Data;
  close: () => void;
}) {
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  const path = url + "?excel=" + type;
  const scoped = useBranchUrl();
  return (
    <Modal
      title="Nhập từ Excel"
      hint={place}
      close={close}
      busy={busy}
      label="Nhập dữ liệu"
      submit={(f) =>
        save(f, path + (type === "purchase" ? "&supplier=" + field(f, "supplier") : ""))
      }
    >
      <a className="font-semibold text-brand-700 underline" href={scoped(path)}>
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
  );
}
export function Lock({ d }: { d: Money }) {
  const [branch, setBranch] = useState<string | null>(null);
  if (!d.access.admin || !d.access.finance) return null;
  return (
    <>
      <PickPlace d={d} ask="Khóa sổ chi nhánh nào?" onPick={setBranch}>
        Khóa sổ
      </PickPlace>
      {branch !== null && (
        <BranchIn branch={branch}>
          <LockDialog
            today={d.places.find((p) => p.branchId === branch)?.today ?? d.today}
            close={() => setBranch(null)}
          />
        </BranchIn>
      )}
    </>
  );
}
function LockDialog({ today, close }: { today: string; close: () => void }) {
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  return (
    <Modal
      title="Khóa sổ kho và quỹ"
      hint={place}
      close={close}
      busy={busy}
      label="Xác nhận khóa sổ"
      submit={(f) => save({ op: "lock", through: field(f, "through") })}
    >
      <Notice>Các ngày đã khóa không thể mở lại. Hãy hoàn tất các phiếu tạm trước khi khóa.</Notice>
      <Field label="Khóa đến hết ngày">
        <DateInput required name="through" max={today} />
      </Field>
    </Modal>
  );
}
