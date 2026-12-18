"use client";
import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { newKey } from "@/lib/client/key";
import { Search } from "lucide-react";
import type { overview, campaigns } from "@/modules/crm/reports";
export type Dashboard = Awaited<ReturnType<typeof overview>>;
export type Programs = Awaited<ReturnType<typeof campaigns>>;
export const root = "/api/admin/crm";
export function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  async function save(body: unknown, url = root, ok = "Đã lưu") {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    try {
      await apiFetch(url, { method: "POST", body, idempotencyKey: newKey("crm") });
      router.refresh();
      toast.success(ok);
      return true;
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
      return false;
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  return { busy, save };
}
export function ExcelImport({ promotion }: { promotion?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const { busy, save } = useSave();
  return (
    <>
      <Button loading={busy} onClick={() => input.current?.click()}>
        {promotion ? "Nhập mã từ Excel" : "Nhập Excel"}
      </Button>
      <input
        ref={input}
        type="file"
        className="hidden"
        accept=".xlsx"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          e.target.value = "";
          const form = new FormData();
          form.set("file", file);
          await save(
            form,
            root + "/excel" + (promotion ? "?promotion=" + promotion : ""),
            "Đã nhập Excel",
          );
        }}
      />
    </>
  );
}
export function Grid({ labels, children }: { labels: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm [&_td]:px-2.5 [&_td]:py-3 [&_tr]:border-b [&_tr]:border-line-soft [&_tbody_tr:last-child]:border-0 [&_tbody_tr:hover]:bg-soft">
        <thead className="text-[13px] text-muted">
          <tr>
            {labels.map((x, i) => (
              <th key={i} className="px-2.5 py-2 font-semibold whitespace-nowrap">
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3 py-2 text-[13px]! font-semibold",
        active
          ? "border-brand-950 bg-brand-950 text-white"
          : "border-line-2 bg-white hover:bg-sunk",
      )}
    >
      {children}
    </button>
  );
}
export function Tag({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <span
      className={cn(
        "inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
        dark ? "bg-brand-100 text-brand-800" : "bg-sunk text-muted",
      )}
    >
      {children}
    </span>
  );
}
export function Find({ q, set, hint }: { q: string; set: (v: string) => void; hint: string }) {
  return (
    <label className="relative block">
      <Search className="absolute top-3.5 left-3 text-muted" size={15} />
      <Input
        aria-label={hint}
        className="w-60 pl-9"
        value={q}
        placeholder={hint}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
export function Num({
  label,
  value,
  set,
  min = 0,
  max = 2000000000,
}: {
  label: string;
  value: number;
  set: (v: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <Field label={label}>
      <Input
        type="number"
        min={min}
        max={max}
        value={value || ""}
        placeholder="0"
        onChange={(e) => set(Number(e.target.value))}
      />
    </Field>
  );
}
export function Pick({
  label,
  items,
  value,
  set,
  empty = "Tất cả",
}: {
  label: string;
  items: { id: string; name: string }[];
  value: string | null;
  set: (v: string) => void;
  empty?: string;
}) {
  return (
    <Field label={label}>
      <Select value={value ?? ""} onChange={(e) => set(e.target.value)}>
        <option value="">{empty}</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}
export function Meter({ name, value, ratio }: { name: string; value: string; ratio: number }) {
  return (
    <div className="flex items-center gap-3 py-1.5 text-sm">
      <span className="min-w-28 flex-1">{name}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-sunk">
        <div
          className="h-full rounded-full bg-brand-600"
          style={{ width: Math.max(0, Math.min(ratio * 100, 100)) + "%" }}
        />
      </div>
      <b className="min-w-16 text-right text-[13px]">{value}</b>
    </div>
  );
}
