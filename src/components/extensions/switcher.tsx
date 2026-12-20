"use client";
import { enterWorkspace } from "@/components/auth/idle-lock";

import { useState } from "react";
import { Store } from "lucide-react";
import { useApi } from "@/lib/client/use-api";
import { apiFetch } from "@/lib/client/api";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/inventory/common";
import type { memberships } from "@/modules/extensions/branches";
export function BranchPicker({
  compact = false,
  preferred,
}: {
  compact?: boolean;
  preferred?: string;
}) {
  const { data } = useApi<{
    active: string;
    userId: string;
    branches: Awaited<ReturnType<typeof memberships>>;
  }>("/api/branches", ["branches.changed"]);
  const [open, set] = useState(false),
    [busy, wait] = useState(false);
  if (
    !data ||
    data.branches.length < 2 ||
    !data.branches.some((b) => b.id === data.active && b.owner)
  )
    return null;
  const current = data.branches.find((b) => b.id === data.active)?.name;
  return (
    <>
      <button
        type="button"
        title={current + " · Đổi chi nhánh"}
        aria-label={preferred ? "Đổi nơi làm việc" : "Đổi chi nhánh"}
        className="flex min-w-0 items-center gap-2 rounded-ctl border border-line bg-white p-2 text-sm font-semibold text-brand-800 hover:bg-brand-50"
        onClick={() => set(true)}
      >
        <Store className="shrink-0" size={18} />
        {!compact && (
          <>
            {preferred ? (
              "Đổi nơi làm việc"
            ) : (
              <>
                <span className="truncate">{current}</span>
                <span className="ml-auto text-xs">Đổi</span>
              </>
            )}
          </>
        )}
      </button>
      {open && (
        <Modal
          title="Đổi chi nhánh"
          hint="Lưu công việc tại chi nhánh hiện tại trước khi chuyển. Các thẻ đang mở cũng sẽ đổi chi nhánh."
          busy={busy}
          label="Đổi chi nhánh"
          close={() => set(false)}
          submit={async (f) => {
            wait(true);
            try {
              const r = await apiFetch<{ home: string }>("/api/auth/login", {
                body: { userId: data.userId, secret: f.get("secret"), branchId: f.get("dest") },
              });
              enterWorkspace(r.home);
              return true;
            } finally {
              wait(false);
            }
          }}
        >
          <Field label="Nơi làm việc">
            <Select
              key={preferred}
              name="dest"
              defaultValue={
                preferred !== data.active && data.branches.some((b) => b.id === preferred)
                  ? preferred
                  : undefined
              }
            >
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
