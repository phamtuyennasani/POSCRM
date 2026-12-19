"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MonitorSmartphone } from "lucide-react";
import { LogoMark } from "@/components/ui/logo";
import { PinDots, PinPad } from "@/components/ui/pin-pad";
import { PIN_LENGTH } from "@/modules/auth/pin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useCookie, useNow } from "@/lib/client/clock";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/text";
import { formatTime, formatWeekdayDate, greeting } from "@/lib/format";

interface LoginUser {
  id: string;
  name: string;
  roleName: string;
  roleCode: string | null;
  loginMethod: "PIN" | "PASSWORD";
  locked: boolean;
}

interface UsersResponse {
  branch: { id: string; name: string };
  multiple?: boolean;
  status: {
    liveConnections: number;
    lastBackup: { at: string; ok: boolean } | null;
    shift: { name: string; openedBy: string; openedAt: string } | null;
  };
  users: LoginUser[];
}

const LAST_USER_KEY = "poscrm_last_user";

export function LoginScreen() {
  const router = useRouter();
  const search = useSearchParams();
  const [data, setData] = useState<UsersResponse | null>(null);
  const [selected, setSelected] = useState<string>("");
  const [secret, setSecret] = useState("");
  const [other, selectBranch] = useState(false),
    [branchError, showError] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow();
  const cookieDevice = useCookie("poscrm_device");
  const [deviceOverride, setDevice] = useState<string | null>(null);
  const device = deviceOverride ?? cookieDevice;
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [deviceDraft, setDeviceDraft] = useState("");

  useEffect(() => {
    apiFetch<UsersResponse>("/api/auth/users")
      .then((d) => {
        setData(d);
        // Chọn sẵn người dùng gần nhất trên thiết bị này (đổi người, khóa màn hình).
        const last = window.localStorage.getItem(LAST_USER_KEY);
        const preferred = d.users.find((u) => u.id === last)?.id;
        setSelected((s) => s || preferred || d.users[0]?.id || "");
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const user = useMemo(() => data?.users.find((u) => u.id === selected), [data, selected]);
  const isPassword = user?.loginMethod === "PASSWORD";

  async function submit(value = secret) {
    if (!user || busy) return;
    if (!isPassword && value.length < PIN_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<{ home: string }>("/api/auth/login", {
        body: { userId: user.id, secret: value, deviceName: device || undefined },
      });
      window.localStorage.setItem(LAST_USER_KEY, user.id);
      router.replace(r.home);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setSecret("");
    } finally {
      setBusy(false);
    }
  }

  function saveDevice() {
    const name = deviceDraft.trim().slice(0, 60);
    document.cookie = `poscrm_device=${encodeURIComponent(name)}; path=/; max-age=${60 * 60 * 24 * 3650}; samesite=lax`;
    setDevice(name);
    setDeviceOpen(false);
  }

  return (
    <main className="flex min-h-screen flex-col lg:flex-row">
      <section className="relative flex flex-col overflow-hidden bg-brand-950 px-8 py-8 text-white lg:w-[48%] lg:px-14 lg:py-12">
        <div className="flex items-center gap-3">
          <LogoMark size={44} />
          <div className="leading-tight">
            <div className="text-[19px] font-bold">PosCRM</div>
            <div className="text-[13px] text-white/75">Phần mềm bán hàng nhà hàng</div>
          </div>
        </div>
        <div className="mt-8 lg:mt-auto">
          <div className="num text-[64px] leading-none font-bold tracking-tight lg:text-[96px]">
            {now ? formatTime(now) : "--:--"}
          </div>
          <div className="mt-3 text-lg text-white/85">{now ? formatWeekdayDate(now) : ""}</div>
          <ul className="mt-6 space-y-2.5 text-[15px] text-white/90">
            <li className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[#5ED39A]" />
              Máy chủ tại quán đang chạy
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
        <div className="mt-8 flex items-center justify-between gap-4 text-[13px] text-white/70 lg:mt-auto">
          <span>Mất internet vẫn bán bình thường qua wifi của quán.</span>
          <a className="font-semibold text-white underline" href="/cham-ca">
            Chấm công
          </a>
          <button
            onClick={() => {
              setDeviceDraft(device);
              setDeviceOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-[8px] px-2 py-1 text-white/80 hover:bg-white/10"
          >
            <MonitorSmartphone size={15} />
            {device || "Đặt tên thiết bị"}
          </button>
        </div>
        <svg
          aria-hidden
          className="pointer-events-none absolute right-[-120px] bottom-[-120px] hidden opacity-30 lg:block"
          width="520"
          height="520"
          viewBox="0 0 520 520"
          fill="none"
          stroke="#D4B06A"
          strokeWidth="2"
        >
          <path d="M260 20 500 260 260 500 20 260Z" />
          <path d="M260 90 430 260 260 430 90 260Z" />
          <path d="M260 160 360 260 260 360 160 260Z" />
        </svg>
      </section>

      <section className="flex flex-1 flex-col px-6 py-8 lg:px-14 lg:py-12 short:lg:py-6">
        <h1 className="text-[30px] font-bold short:text-[26px]">
          {now ? greeting(now) : "Xin chào"}
        </h1>
        <p className="mt-1 text-base text-subtle">Chọn tên của bạn rồi nhập mã PIN.</p>
        {data?.multiple && (
          <button
            type="button"
            className="mt-2 self-start font-semibold text-brand-800"
            onClick={() => {
              showError("");
              selectBranch(true);
            }}
          >
            Đăng nhập chi nhánh khác
          </button>
        )}
        {other && (
          <Dialog open onClose={() => selectBranch(false)} title="Đăng nhập chi nhánh khác">
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                try {
                  const f = Object.fromEntries(new FormData(e.currentTarget));
                  const r = await apiFetch<{ home: string }>("/api/auth/login", {
                    body: { ...f, deviceName: device || undefined },
                  });
                  location.assign(r.home);
                } catch (err) {
                  showError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Input
                name="branchCode"
                placeholder="Mã chi nhánh"
                aria-label="Mã chi nhánh"
                maxLength={10}
                required
              />
              <Input
                name="username"
                placeholder="Tên đăng nhập"
                aria-label="Tên đăng nhập"
                autoComplete="username"
                required
              />
              <Input
                name="secret"
                type="password"
                placeholder="Mật khẩu hoặc PIN"
                aria-label="Mật khẩu hoặc PIN"
                autoComplete="current-password"
                required
              />
              {branchError && <p role="alert">{branchError}</p>}
              <Button type="submit" variant="primary" loading={busy}>
                Đăng nhập
              </Button>
            </form>
          </Dialog>
        )}

        <div className="mt-6 grid grid-cols-2 gap-2.5 short:mt-4 sm:grid-cols-3 xl:grid-cols-4">
          {(data?.users ?? []).map((u) => (
            <button
              key={u.id}
              onClick={() => {
                setSelected(u.id);
                setSecret("");
                setError(null);
              }}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-[14px] border px-3 py-4 transition-colors short:gap-1 short:py-2.5",
                u.id === selected
                  ? "border-brand-700 bg-brand-50"
                  : "border-line bg-white hover:bg-soft",
              )}
            >
              <span
                className={cn(
                  "flex h-12 w-12 items-center justify-center rounded-full text-base font-bold short:h-10 short:w-10",
                  u.roleCode === "OWNER"
                    ? "bg-gold-600 text-white"
                    : u.id === selected
                      ? "bg-brand-700 text-white"
                      : "bg-sunk-2 text-ink-2",
                )}
              >
                {u.roleCode === "OWNER" ? "CQ" : initials(u.name, 1)}
              </span>
              <span className="text-[15px] font-semibold">{u.name}</span>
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
          {!data && !error
            ? Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="h-[120px] animate-pulse rounded-[14px] bg-white" />
              ))
            : null}
        </div>

        <div className="mt-5 flex flex-col items-center gap-4 rounded-[18px] border border-line bg-white px-6 py-6 short:mt-3 short:gap-3 short:py-4">
          {search.get("het-phien") ? (
            <p className="text-sm text-gold-900">Phiên đăng nhập đã hết, vui lòng đăng nhập lại.</p>
          ) : null}
          {search.get("khoa") ? (
            <p className="text-sm text-gold-900">
              Màn hình đã khóa. Nhập mã để dùng tiếp, hoặc chọn người khác.
            </p>
          ) : null}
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
                    placeholder="Mật khẩu"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                  />
                  <Button type="submit" variant="dark" size="lg" loading={busy}>
                    Đăng nhập
                  </Button>
                </form>
              ) : (
                <>
                  <PinDots length={PIN_LENGTH} filled={secret.length} error={!!error} />
                  <PinPad
                    size="lg"
                    value={secret}
                    disabled={busy}
                    onChange={(v) => {
                      setSecret(v);
                      setError(null);
                      if (v.length === PIN_LENGTH) void submit(v);
                    }}
                    onSubmit={(v) => void submit(v)}
                  />
                  <Button
                    variant="dark"
                    size="lg"
                    className="w-[248px]"
                    disabled={secret.length < PIN_LENGTH}
                    loading={busy}
                    onClick={() => void submit()}
                  >
                    Vào
                  </Button>
                </>
              )}
            </>
          ) : null}
          {error ? (
            <p className="max-w-md text-center text-sm font-medium text-danger-700">{error}</p>
          ) : null}
        </div>
      </section>

      <Dialog
        open={deviceOpen}
        onClose={() => setDeviceOpen(false)}
        size="sm"
        title="Tên thiết bị này"
        description="Tên hiện trong nhật ký thao tác, ví dụ Thu ngân 1, Máy quản lý."
        footer={
          <>
            <Button onClick={() => setDeviceOpen(false)}>Hủy</Button>
            <Button variant="primary" onClick={saveDevice}>
              Lưu
            </Button>
          </>
        }
      >
        <Input
          value={deviceDraft}
          onChange={(e) => setDeviceDraft(e.target.value)}
          placeholder="Thu ngân 1"
          maxLength={60}
        />
      </Dialog>
    </main>
  );
}
