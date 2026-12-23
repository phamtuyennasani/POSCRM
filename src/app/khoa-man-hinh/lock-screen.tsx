"use client";

import { useState } from "react";
import { DeviceName } from "@/components/auth/device-name";
import { enterWorkspace, signOut, IdleLock } from "@/components/auth/idle-lock";
import type { lockedScreen } from "@/modules/auth/screen-lock";
import { LockKeyhole, LogOut } from "lucide-react";
import { LogoMark } from "@/components/ui/logo";
import { PinDots, PinPad } from "@/components/ui/pin-pad";
import { PIN_LENGTH } from "@/modules/auth/pin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useNow } from "@/lib/client/clock";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/text";
import { formatTime, formatWeekdayDate } from "@/lib/format";

export function LockScreen({
  data,
}: {
  data: NonNullable<Awaited<ReturnType<typeof lockedScreen>>>;
}) {
  const [selected, setSelected] = useState(data.userId);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useNow();
  // Chưa có giờ tức là trang chưa chạy xong phía trình duyệt: số PIN hay tên bấm lúc này sẽ bị mất,
  // nên tắt nút tới khi bấm được.
  const waiting = busy || !now;
  const user = data.users.find((u) => u.id === selected);
  const isPassword = user?.loginMethod === "PASSWORD";
  async function submit(value = secret) {
    if (!user || busy || !value || (!isPassword && value.length !== PIN_LENGTH)) return;
    setBusy(true);
    setError(null);
    try {
      const { home } = await apiFetch<{ home: string }>("/api/auth/login", {
        body: { userId: user.id, branchId: data.branch.id, secret: value },
      });
      enterWorkspace(home);
    } catch (e) {
      setError(errorMessage(e));
      setSecret("");
      setBusy(false);
    }
  }
  return (
    <main className="flex min-h-dvh flex-col lg:flex-row">
      <IdleLock minutes={0} />
      <section className="relative flex flex-col overflow-hidden bg-brand-950 px-6 py-4 text-white lg:w-[38%] lg:max-w-[580px] lg:px-10 lg:py-12 xl:px-14">
        <div className="flex items-center gap-3">
          <LogoMark size={44} />
          <div className="leading-tight">
            <div className="text-xl font-semibold">PosCRM</div>
            <div className="text-[13px] text-white/75">{data.branch.name}</div>
          </div>
        </div>
        <div className="mt-8 hidden lg:block lg:mt-auto">
          <div className="num text-[64px] leading-none font-bold tracking-tight lg:text-[96px]">
            {now ? formatTime(now) : "--:--"}
          </div>
          <div className="mt-3 text-lg text-white/85">{now ? formatWeekdayDate(now) : ""}</div>
          <ul className="mt-8 hidden space-y-4 lg:block border-t border-white/15 pt-6 text-sm text-white/90">
            <li className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[#5ED39A]" />
              Máy chủ của quán đang chạy
              {data ? ` · ${data.status.liveConnections} thiết bị kết nối` : ""}
            </li>
            <li className="flex items-center gap-2.5">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  data?.status.lastBackup?.ok === false
                    ? "bg-[#F08A7E]"
                    : data?.status.lastBackup
                      ? "bg-[#5ED39A]"
                      : "bg-gold-500",
                )}
              />
              {data?.status.lastBackup
                ? `Sao lưu lúc ${formatTime(data.status.lastBackup.at)} ${data.status.lastBackup.ok ? "thành công" : "bị lỗi, báo quản lý"}`
                : "Chưa có bản sao lưu tự động"}
            </li>
            {data ? (
              <li className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    data.status.shift ? "bg-[#5ED39A]" : "bg-gold-500",
                  )}
                />
                {data.status.shift
                  ? `${data.status.shift.name.split(" · ")[0]} đang mở · ${data.status.shift.openedBy} từ ${formatTime(data.status.shift.openedAt)}`
                  : "Chưa mở ca"}
              </li>
            ) : null}
          </ul>
        </div>
        <div className="mt-8 hidden lg:flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-white/15 pt-5 text-[13px] text-white/80 lg:mt-auto [&>span]:w-full">
          {data && !data.online && <span>Mất internet vẫn bán bình thường qua wifi của quán.</span>}
          {data?.qrAttendanceEnabled && (
            <a className="font-semibold text-white underline" href="/cham-ca">
              Chấm công
            </a>
          )}

          <DeviceName />
        </div>
      </section>
      <section className="mx-auto flex w-full max-w-[848px] flex-1 flex-col justify-center px-5 py-6 sm:px-10 lg:py-10 short:lg:py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <LockKeyhole className="text-brand-700" size={23} /> Màn hình đã khóa
          </h1>
          <button
            type="button"
            disabled={waiting}
            className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-brand-700"
            onClick={signOut}
          >
            <LogOut size={16} /> Về đăng nhập
          </button>
        </div>
        <p className="mt-1 text-[15px] text-subtle">
          {data.duty
            ? "Chọn người đang trực để tiếp tục bán hàng hoặc Quản lý để trở lại điều hành."
            : "Chọn tài khoản rồi nhập PIN hoặc mật khẩu để mở khóa."}
        </p>
        <div className="mt-5 grid max-h-[28dvh] overflow-auto grid-cols-2 gap-3 short:mt-4 sm:grid-cols-3">
          {(data?.users ?? []).map((u) => (
            <button
              key={u.id}
              disabled={waiting}
              aria-pressed={u.id === selected}
              onClick={() => {
                setSelected(u.id);
                setSecret("");
                setError(null);
              }}
              className={cn(
                "grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-xl border p-3 text-left transition-colors sm:p-4",
                u.id === selected
                  ? "border-brand-700 bg-brand-50"
                  : "border-line bg-white hover:bg-soft",
              )}
            >
              <span
                className={cn(
                  "row-span-2 flex size-9 items-center justify-center rounded-full text-sm font-semibold sm:size-11",
                  u.roleCode === "OWNER"
                    ? "bg-gold-100 text-gold-900"
                    : u.id === selected
                      ? "bg-brand-700 text-white"
                      : "bg-sunk-2 text-ink-2",
                )}
              >
                {u.roleCode === "OWNER" ? "CQ" : initials(u.name, 1)}
              </span>
              <span className="wrap-anywhere text-[15px] font-semibold">{u.name}</span>
              <span
                className={cn(
                  "text-xs",
                  u.locked ? "font-semibold text-danger-700" : "text-subtle",
                )}
              >
                {u.locked ? "Đang khóa tạm" : u.roleName}
              </span>
            </button>
          ))}
        </div>
        <div className="mt-5 flex flex-col items-center gap-4 rounded-2xl border border-line bg-white px-5 py-5 shadow-lift short:mt-3 short:gap-3 short:py-4">
          {!user && (
            <p role="status" className="text-sm text-muted">
              Chọn một tài khoản đang làm việc tại chi nhánh này.
            </p>
          )}
          {user ? (
            <>
              <p className="text-[15px] text-muted">
                {isPassword ? "Mật khẩu của" : "Mã PIN của"} <b className="text-ink">{user.name}</b>
              </p>
              {isPassword ? (
                <form
                  className="flex w-full max-w-sm flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                  }}
                >
                  <Input
                    type="password"
                    autoFocus
                    autoComplete="current-password"
                    aria-label="Mật khẩu"
                    placeholder="Mật khẩu"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                  />
                  <Button type="submit" variant="dark" size="lg" loading={busy}>
                    Mở khóa
                  </Button>
                </form>
              ) : (
                <>
                  <PinDots length={PIN_LENGTH} filled={secret.length} error={!!error} />
                  <PinPad
                    size="lg"
                    value={secret}
                    disabled={waiting}
                    onChange={(v) => {
                      setSecret(v);
                      setError(null);
                      if (v.length === PIN_LENGTH) void submit(v);
                    }}
                    onSubmit={(v) => void submit(v)}
                  />

                  {busy && <p role="status">Đang mở khóa…</p>}
                </>
              )}
            </>
          ) : null}
          {error && (
            <p role="alert" className="text-center text-sm font-medium text-danger-700">
              {error}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
