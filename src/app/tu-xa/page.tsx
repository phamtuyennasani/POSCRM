"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
export default function Remote() {
  const router = useRouter();
  const [error, set] = useState(""),
    [busy, wait] = useState(false);
  return (
    <main className="grid min-h-dvh place-items-center bg-soft px-6">
      <form
        className="w-full max-w-md space-y-4 rounded-3xl border border-line bg-white p-7"
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          try {
            await apiFetch("/api/remote/login", {
              body: Object.fromEntries(new FormData(e.currentTarget)),
            });
            router.replace("/quan-ly");
          } catch (e) {
            set(errorMessage(e));
            wait(false);
          }
        }}
      >
        <p className="font-bold text-brand-700">PosCRM</p>
        <h1 className="text-2xl font-bold">Báo cáo từ xa</h1>
        <p className="text-sm text-muted">Dùng tài khoản có quyền xem báo cáo cả quán.</p>
        <Field label="Tên đăng nhập">
          <Input required name="username" autoComplete="username" />
        </Field>
        <Field label="Mật khẩu">
          <Input required name="secret" type="password" autoComplete="current-password" />
        </Field>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <Button loading={busy} variant="primary" className="w-full" type="submit">
          Đăng nhập
        </Button>
      </form>
    </main>
  );
}
