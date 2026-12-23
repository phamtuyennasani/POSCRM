"use client";

import { BRANCH_HEADER } from "@/lib/branch-scope";

// Gọi API JSON của máy chủ từ trình duyệt. Lỗi trả về dạng { error: { code, message } }.

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
  }
}

export interface Approval {
  userId: string;
  pin: string;
}

// Khi đang rời phiên, phản hồi 401 từ yêu cầu cũ không được ghi đè đích khóa / đổi người.
let leavingSession = false;
export const isLeavingSession = () => leavingSession;
export function beginSessionExit() {
  if (leavingSession) return false;
  leavingSession = true;
  return true;
}

export async function apiFetch<T = unknown>(
  url: string,
  opts: {
    method?: string;
    body?: unknown;
    approval?: Approval | null;
    signal?: AbortSignal;
    idempotencyKey?: string;
    /** Chi nhánh của lệnh. Trang Quản lý dùng useBranchApi để tự điền; bỏ trống là theo phiên đăng nhập. */
    branch?: string;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (opts.branch) headers[BRANCH_HEADER] = opts.branch;
  const isForm = typeof FormData !== "undefined" && opts.body instanceof FormData;
  if (opts.body !== undefined && !isForm) headers["content-type"] = "application/json";
  if (opts.approval) headers["x-approval"] = JSON.stringify(opts.approval);
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers,
      body: isForm
        ? (opts.body as FormData)
        : opts.body !== undefined
          ? JSON.stringify(opts.body)
          : undefined,
      signal: opts.signal,
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("NETWORK", "Chưa kết nối được máy chủ quán. Kiểm tra mạng rồi thử lại.", 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code: string; message: string; details?: unknown } } | null)
      ?.error;
    if (
      res.status === 401 &&
      !leavingSession &&
      !opts.approval &&
      typeof window !== "undefined" &&
      !url.startsWith("/api/auth/") &&
      url !== "/api/clock"
    ) {
      window.location.replace("/dang-nhap?het-phien=1");
    }
    throw new ApiError(
      err?.code ?? "INTERNAL",
      err?.message ?? `Máy chủ trả lỗi ${res.status}`,
      res.status,
      err?.details,
    );
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Có lỗi xảy ra";
}
