"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { PinDots, PinPad } from "@/components/ui/pin-pad";
import { PIN_LENGTH } from "@/modules/auth/pin";
import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { apiFetch, ApiError, type Approval } from "@/lib/client/api";
import { useBranchValue } from "@/lib/client/branch-scope";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/text";

// Hộp thoại "nhập PIN quản lý để duyệt" dùng chung cho thao tác nhạy cảm (0.3.7).
// Cách dùng: const withApproval = useApproval();
//   await withApproval({ permission, what: "hủy món" }, (approval) => apiFetch(url, { body, approval }));

interface Approver {
  userId: string;
  name: string;
  roleName: string;
  loginMethod: "PIN" | "PASSWORD";
}

interface Pending {
  permission: string;
  what: string;
  userName?: string;
  attempt: (a: Approval) => Promise<unknown>;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

type Run = <T>(
  opts: { permission: string; what: string; userName?: string; branch?: string },
  fn: (approval: Approval | null) => Promise<T>,
) => Promise<T>;

const Ctx = createContext<Run | null>(null);

export function useApproval(): Run {
  const ctx = useContext(Ctx);
  // Ở trang Quản lý, người duyệt phải là người của chi nhánh đang thao tác, không phải chi nhánh đăng nhập
  const branch = useBranchValue();
  const run: Run = useCallback(
    (opts, fn) => {
      if (!ctx) throw new Error("Thiếu ApprovalProvider");
      return ctx({ branch, ...opts }, fn);
    },
    [ctx, branch],
  );
  if (!ctx) throw new Error("Thiếu ApprovalProvider");
  return run;
}

export class ApprovalCancelled extends Error {
  constructor() {
    super("Đã hủy duyệt");
  }
}

export function ApprovalProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [approvers, setApprovers] = useState<Approver[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<Pending | null>(null);

  const run: Run = useCallback(async (opts, fn) => {
    try {
      return await fn(null);
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "APPROVAL_REQUIRED") throw e;
    }
    const list = await apiFetch<{ approvers: Approver[] }>(
      `/api/auth/approvers?permission=${encodeURIComponent(opts.permission)}`,
      { branch: opts.branch },
    );
    setApprovers(list.approvers);
    // Ưu tiên người duyệt bằng PIN (quản lý đứng quầy), chủ quán dùng mật khẩu xếp sau
    setSelected(
      (list.approvers.find((a) => a.loginMethod === "PIN") ?? list.approvers[0])?.userId ?? "",
    );
    setPin("");
    setError(null);
    return new Promise((resolve, reject) => {
      const p: Pending = {
        ...opts,
        attempt: (a) => fn(a),
        resolve: resolve as (v: unknown) => void,
        reject,
      };
      pendingRef.current = p;
      setPending(p);
    }) as Promise<never>;
  }, []);

  const close = () => {
    pendingRef.current?.reject(new ApprovalCancelled());
    pendingRef.current = null;
    setPending(null);
  };

  const submit = async (value: string) => {
    const p = pendingRef.current;
    if (!p || !selected || value.length < 4 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await p.attempt({ userId: selected, pin: value });
      pendingRef.current = null;
      setPending(null);
      p.resolve(result);
    } catch (e) {
      if (e instanceof ApiError && ["UNAUTHORIZED", "FORBIDDEN", "LOCKED"].includes(e.code)) {
        setError(e.message);
        setPin("");
      } else {
        pendingRef.current = null;
        setPending(null);
        p.reject(e);
      }
    } finally {
      setBusy(false);
    }
  };

  const approver = approvers.find((a) => a.userId === selected);
  const usePassword = approver?.loginMethod === "PASSWORD";

  return (
    <Ctx.Provider value={run}>
      {children}
      <Dialog open={!!pending} onClose={close} size="sm" title="Cần quản lý duyệt">
        {pending ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3 rounded-[12px] bg-gold-50 px-3.5 py-3 text-[13px] text-gold-900">
              <ShieldCheck size={18} className="mt-0.5 shrink-0" />
              <div>
                {pending.userName
                  ? `${pending.userName} không có quyền ${pending.what}.`
                  : `Thao tác ${pending.what} cần quản lý duyệt.`}{" "}
                Nhờ quản lý nhập PIN để duyệt.
              </div>
            </div>
            {approvers.length === 0 ? (
              <p className="text-sm text-danger-700">
                Chưa có ai được quyền duyệt thao tác này. Chủ quán cần cấp quyền ở trang Vai trò,
                quyền.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {approvers.map((a) => (
                  <button
                    key={a.userId}
                    type="button"
                    onClick={() => {
                      setSelected(a.userId);
                      setPin("");
                      setError(null);
                    }}
                    className={cn(
                      "flex items-center gap-2 rounded-[12px] border px-3 py-2 text-left text-sm",
                      a.userId === selected
                        ? "border-brand-700 bg-brand-50"
                        : "border-line-2 bg-white",
                    )}
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                      {initials(a.name)}
                    </span>
                    <span>
                      <span className="block font-semibold">{a.name}</span>
                      <span className="block text-xs text-subtle">{a.roleName}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {usePassword ? (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit(pin);
                }}
              >
                <Input
                  type="password"
                  placeholder="Mật khẩu chủ quán"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  autoComplete="off"
                  data-autofocus
                />
                <Button type="submit" variant="primary" loading={busy}>
                  Duyệt
                </Button>
              </form>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <PinDots length={PIN_LENGTH} filled={pin.length} error={!!error} />
                <PinPad
                  value={pin}
                  disabled={busy || approvers.length === 0}
                  onChange={(v) => {
                    setPin(v);
                    setError(null);
                    if (v.length === PIN_LENGTH) void submit(v);
                  }}
                  onSubmit={(v) => void submit(v)}
                />
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={pin.length < PIN_LENGTH}
                  loading={busy}
                  onClick={() => void submit(pin)}
                >
                  Duyệt
                </Button>
              </div>
            )}
            {error ? (
              <p className="text-center text-sm font-medium text-danger-700">{error}</p>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </Ctx.Provider>
  );
}
