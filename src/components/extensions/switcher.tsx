"use client";
import { useState } from "react";
import { Store } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiFetch } from "@/lib/client/api";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/inventory/common";
import type { memberships } from "@/modules/extensions/branches";
export function BranchPicker({ compact = false }: { compact?: boolean }) {
  const { data } = useApi<{
    active: string;
    userId: string;
    branches: Awaited<ReturnType<typeof memberships>>;
  }>("/api/branches");
  const [open, set] = useState(false),
    [busy, wait] = useState(false);
  if (!data || data.branches.length < 2) return null;
  const current = data.branches.find((b) => b.id === data.active)?.name;
  return (
    <>
      <button
        type="button"
        title={current + " · Đổi chi nhánh"}
        aria-label="Đổi chi nhánh"
        className="flex items-center gap-2 rounded-xl p-2 text-sm font-semibold"
        onClick={() => set(true)}
      >
        <Store size={20} />
        {!compact && current}
      </button>
      {open && (
        <Modal
          title="Đổi chi nhánh"
          hint="Lưu xong các thao tác tại quầy này rồi đăng nhập vào chi nhánh khác."
          busy={busy}
          label="Đổi chi nhánh"
          close={() => set(false)}
          submit={async (f) => {
            wait(true);
            try {
              const r = await apiFetch<{ home: string }>("/api/auth/login", {
                body: { userId: data.userId, secret: f.get("secret"), branchId: f.get("dest") },
              });
              location.assign(r.home);
              return true;
            } finally {
              wait(false);
            }
          }}
        >
          <Field label="Nơi làm việc">
            <Select name="dest">
              {data.branches
                .filter((b) => b.id !== data.active)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} · {b.role}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Mã PIN hoặc mật khẩu của bạn">
            <Input type="password" name="secret" autoComplete="current-password" required />
          </Field>
        </Modal>
      )}
    </>
  );
}
