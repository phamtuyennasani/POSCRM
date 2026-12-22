"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Building2, Eye, EyeOff, KeyRound, ScanLine, UserRound } from "lucide-react";
import { DeviceName } from "@/components/auth/device-name";
import { enterWorkspace } from "@/components/auth/idle-lock";
import { LogoMark } from "@/components/ui/logo";
import { ApiError, apiFetch, errorMessage } from "@/lib/client/api";
import { Cafe } from "./cafe";

export function LoginScreen({
  branch,
  multiple,
  expired,
  attendance,
}: {
  branch: string;
  multiple: boolean;
  expired: boolean;
  attendance: boolean;
}) {
  const [visible, reveal] = useState(false);
  const [error, showError] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  // Máy mới đang chờ duyệt: hỏi mỗi 5 giây để tự mở lại ô PIN khi quản lý bấm Duyệt (8A.3).
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      apiFetch<{ deviceApproved?: boolean }>("/api/auth/users")
        .then((d) => {
          if (d.deviceApproved === false) return;
          setWaiting(null);
          setNotice("Máy đã được duyệt. Nhập lại mã PIN để vào.");
        })
        .catch(() => {}); // mất mạng thì lần sau hỏi lại
    }, 5000);
    return () => window.clearInterval(timer);
  }, [waiting]);
  const secret = useRef<HTMLInputElement>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const values = new FormData(e.currentTarget);
    const username = String(values.get("username") ?? "").trim();
    if (!username) {
      showError("Nhập tên đăng nhập.");
      return;
    }
    showError("");
    setNotice("");
    setBusy(true);
    try {
      const { home } = await apiFetch<{ home: string }>("/api/auth/login", {
        body: { username, secret: secret.current?.value },
      });
      enterWorkspace(home);
    } catch (e) {
      setBusy(false);
      reveal(false);
      const code =
        e instanceof ApiError && e.code === "DEVICE_PENDING"
          ? (e.details as { deviceCode?: string } | null)?.deviceCode
          : null;
      setWaiting(code ?? null);
      showError(code ? "" : errorMessage(e));
      if (secret.current) {
        secret.current.value = "";
        secret.current.focus();
      }
    }
  }
  const box =
    "flex h-[54px] items-center gap-3 rounded-xl border border-line-2 bg-white px-4 text-subtle transition focus-within:border-brand-700 focus-within:ring-[3px] focus-within:ring-brand-100 hover:border-line-strong";
  const input =
    "min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-[15px] placeholder:text-[#778881] focus-visible:outline-none";
  return (
    <main className="grid min-h-dvh bg-white lg:grid-cols-[minmax(490px,0.95fr)_1.05fr]">
      <section className="mx-auto flex w-full max-w-[720px] flex-col justify-between px-6 py-6 sm:px-12 sm:py-9 xl:px-[68px]">
        <header className="flex items-center gap-2.5 text-[23px] font-bold tracking-[-.04em] text-brand-950">
          <LogoMark dark size={38} /> PosCRM
        </header>
        <div className="mx-auto w-full max-w-[404px] py-10 sm:py-12">
          <div className="flex items-center gap-2 text-sm font-medium text-brand-700">
            <Building2 size={18} aria-hidden />
            <span>{multiple ? "Chi nhánh theo tài khoản" : branch}</span>
          </div>
          <h1 className="mt-4 text-[36px] leading-tight font-bold tracking-[-.045em] text-brand-950 sm:text-[42px]">
            Đăng nhập
          </h1>
          <p className="mt-2 text-[15px] leading-6 text-subtle">
            Sử dụng tài khoản được cấp tại quán.
          </p>
          {waiting && (
            <div role="status" className="mt-6 rounded-xl border border-gold-500 bg-gold-50 p-4">
              <p className="text-sm font-bold text-gold-900">Chờ quản lý duyệt máy này</p>
              <p className="num mt-2 text-[34px] leading-none font-bold tracking-[.12em] text-brand-950">
                {waiting.slice(0, 3)} {waiting.slice(3)}
              </p>
              <p className="mt-3 text-sm leading-6 text-ink-2">
                Đọc mã này cho quản lý. Máy mới chỉ cần duyệt một lần, duyệt xong trang này tự báo.
                Chủ quán thấy thông báo này thì kiểm tra lại mật khẩu.
              </p>
            </div>
          )}
          {notice && (
            <p role="status" className="mt-5 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">
              {notice}
            </p>
          )}
          {expired && !error && !waiting && !notice && (
            <p role="status" className="mt-5 rounded-xl bg-gold-50 p-3 text-sm text-gold-900">
              Phiên làm việc đã hết. Vui lòng đăng nhập lại.
            </p>
          )}
          <form onSubmit={submit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="username" className="mb-2 block text-sm font-semibold">
                Tên đăng nhập
              </label>
              <div className={box}>
                <UserRound size={19} aria-hidden />
                <input
                  id="username"
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={50}
                  placeholder="Nhập tên đăng nhập"
                  className={input}
                />
              </div>
            </div>
            <div>
              <label htmlFor="secret" className="mb-2 block text-sm font-semibold">
                Mật khẩu hoặc mã PIN
              </label>
              <div className={box}>
                <KeyRound size={19} aria-hidden />
                <input
                  ref={secret}
                  id="secret"
                  name="secret"
                  autoComplete="current-password"
                  type={visible ? "text" : "password"}
                  required
                  maxLength={128}
                  placeholder="Nhập mật khẩu hoặc PIN"
                  className={input}
                  aria-invalid={!!error}
                  aria-describedby={error ? "login-error" : undefined}
                />
                <button
                  type="button"
                  className="-mr-2 grid size-10 place-items-center rounded-lg transition hover:bg-sunk active:scale-95"
                  aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  aria-pressed={visible}
                  onClick={() => reveal(!visible)}
                >
                  {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
            </div>
            {error && (
              <p
                id="login-error"
                role="alert"
                className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-medium text-danger-700"
              >
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="mt-2 flex h-[54px] w-full items-center justify-center gap-2.5 rounded-xl bg-brand-700 text-base font-semibold text-white shadow-sm transition duration-200 hover:bg-brand-800 active:scale-[.985] disabled:opacity-70"
            >
              {busy ? "Đang đăng nhập…" : "Đăng nhập"}
              {!busy && <ArrowRight size={19} />}
            </button>
          </form>
        </div>
        <footer className="-mx-2 flex flex-wrap items-center justify-between gap-2 text-sm text-subtle">
          <DeviceName />
          {attendance && (
            <a
              href="/cham-ca"
              className="flex items-center gap-2 px-2 font-semibold text-brand-700 hover:underline"
            >
              <ScanLine size={18} />
              Chấm công
            </a>
          )}
        </footer>
      </section>
      <aside
        aria-hidden
        className="relative my-4 mr-4 hidden overflow-hidden rounded-[26px] bg-brand-950 lg:block"
      >
        <Cafe />
      </aside>
    </main>
  );
}
