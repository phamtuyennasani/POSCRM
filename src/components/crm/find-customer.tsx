"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/field";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi } from "@/lib/client/branch-scope";
import { toast } from "@/components/ui/toast";
export type Hit = { id: string; name: string; phone: string };
export function Lookup({
  value,
  set,
  create,
}: {
  value: Hit | null;
  set: (c: Hit | null) => void;
  create?: boolean;
}) {
  const [q, search] = useState(""),
    [name, rename] = useState(""),
    [rows, update] = useState<Hit[]>([]),
    [busy, wait] = useState(false);
  const apiFetch = useBranchApi();
  useEffect(() => {
    if (value || q.trim().length < 2) return;
    const controller = new AbortController();
    const t = setTimeout(
      () =>
        apiFetch<{ customers: Hit[] }>("/api/customers?q=" + encodeURIComponent(q), {
          signal: controller.signal,
        })
          .then((r) => update(r.customers))
          .catch((e) => {
            if (!controller.signal.aborted) toast.error("Không tìm được", errorMessage(e));
          }),
      180,
    );
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [q, value, apiFetch]);
  async function add() {
    wait(true);
    try {
      const r = await apiFetch<{ customer: Hit }>("/api/customers", { body: { phone: q, name } });
      set(r.customer);
    } catch (e) {
      toast.error("Chưa thêm được", errorMessage(e));
    } finally {
      wait(false);
    }
  }
  if (value)
    return (
      <div className="flex min-w-0 items-center justify-between gap-3 rounded-ctl bg-brand-50 px-3 py-2 text-sm font-semibold">
        <span className="min-w-0 wrap-anywhere">
          {value.name}
          <span className="num block font-normal text-subtle">{value.phone}</span>
        </span>
        <Button variant="ghost" onClick={() => set(null)}>
          Đổi khách
        </Button>
      </div>
    );
  return (
    <div className="grid gap-2">
      <Field label="Tìm khách" required>
        <Input
          placeholder="Tên, số điện thoại"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            update([]);
          }}
        />
      </Field>
      {rows.length > 0 && (
        <div className="thin-scroll max-h-44 divide-y divide-line-soft overflow-y-auto rounded-ctl border border-line">
          {rows.map((c) => (
            <button
              type="button"
              className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 px-3 py-2 text-left text-sm hover:bg-soft focus-visible:-outline-offset-2"
              key={c.id}
              onClick={() => set(c)}
            >
              <span className="font-semibold">{c.name}</span>
              <span className="num text-subtle">{c.phone}</span>
            </button>
          ))}
        </div>
      )}
      {create && q.replace(/\D/g, "").length >= 10 && !rows.length && (
        <div className="flex gap-2">
          <Input
            placeholder="Tên khách mới"
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <Button loading={busy} onClick={add}>
            + Thêm khách
          </Button>
        </div>
      )}
    </div>
  );
}
