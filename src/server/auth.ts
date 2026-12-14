import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { AppError, forbidden, unauthorized } from "@/lib/errors";
import {
  findSession,
  SESSION_COOKIE,
  DEVICE_COOKIE,
  type SessionUser,
} from "@/modules/auth/session";
import { checkCredentials } from "@/modules/auth/login";
import { type Scope } from "@/modules/auth/permissions";
import type { AuditActor } from "@/modules/audit/audit";

// Kiểm tra đăng nhập và quyền phía máy chủ (0.3.6). Mọi thao tác đều đi qua đây;
// giao diện ẩn nút chỉ để gọn mắt, không thay cho việc kiểm tra ở máy chủ.

export function tokenFrom(
  authorization: string | null,
  cookieValue: string | undefined,
): string | null {
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7).trim() || null;
  return cookieValue ?? null;
}

export interface RequestMeta {
  token: string | null;
  deviceName: string | null;
  ip: string | null;
  userAgent: string | null;
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function buildMeta(
  get: (name: string) => string | null,
  cookie: (name: string) => string | undefined,
): RequestMeta {
  const device = get("x-device-name") ?? cookie(DEVICE_COOKIE) ?? null;
  let deviceName: string | null = null;
  if (device) {
    try {
      deviceName = decodeURIComponent(device).slice(0, 100);
    } catch {
      deviceName = device.slice(0, 100);
    }
  }
  return {
    token: tokenFrom(get("authorization"), cookie(SESSION_COOKIE)),
    deviceName,
    ip: (get("x-forwarded-for")?.split(",")[0] ?? get("x-real-ip") ?? null)?.trim() ?? null,
    userAgent: get("user-agent"),
  };
}

/** Thông tin thiết bị và mã phiên từ một yêu cầu API (dùng được cả trong kiểm thử). */
export function metaFromRequest(req: Request): RequestMeta {
  const cookies = parseCookies(req.headers.get("cookie"));
  return buildMeta(
    (n) => req.headers.get(n),
    (n) => cookies[n],
  );
}

/** Thông tin thiết bị và mã phiên khi đang dựng trang. */
export async function readRequestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const c = await cookies();
  return buildMeta(
    (n) => h.get(n),
    (n) => c.get(n)?.value,
  );
}

/** Người dùng hiện tại, hoặc null. Dùng trong trang và trong API. */
export async function currentUser(): Promise<SessionUser | null> {
  const meta = await readRequestMeta();
  return findSession(meta.token);
}

export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw unauthorized();
  return u;
}

/** Dùng trong trang: chưa đăng nhập thì chuyển về màn đăng nhập. */
export async function pageUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/dang-nhap");
  return u;
}

/** Dùng trong trang: thiếu quyền thì hiện trang báo không có quyền. */
export async function pageUserWith(permission: string): Promise<SessionUser> {
  const u = await pageUser();
  if (!u.grants[permission]) redirect("/khong-co-quyen");
  return u;
}

export function actorOf(user: SessionUser, meta: RequestMeta): AuditActor {
  return {
    branchId: user.branchId,
    userId: user.userId,
    userName: user.displayName,
    deviceName: meta.deviceName ?? user.deviceName,
    ip: meta.ip,
  };
}

export interface Approval {
  userId: string;
  pin: string;
}

export interface AuthorizeResult {
  scope: Scope;
  approvedBy: { id: string; name: string } | null;
}

/**
 * Kiểm tra quyền. Nếu vai trò chỉ có quyền "cần PIN quản lý" thì phải kèm `approval`:
 * người duyệt phải có chính quyền đó ở mức "được làm" (0.3.7, T0.6).
 */
export async function authorize(
  user: SessionUser,
  permission: string,
  approval?: Approval | null,
  meta?: RequestMeta,
): Promise<AuthorizeResult> {
  const scope = user.grants[permission] as Scope | undefined;
  if (!scope) throw forbidden();
  if (scope !== "APPROVAL") return { scope, approvedBy: null };
  if (!approval) {
    throw new AppError("APPROVAL_REQUIRED", "Cần quản lý nhập PIN để duyệt thao tác này", {
      permission,
    });
  }
  const approver = await verifyApprover(user.branchId, permission, approval, meta);
  return { scope, approvedBy: approver };
}

export async function verifyApprover(
  branchId: string,
  permission: string,
  approval: Approval,
  meta?: RequestMeta,
) {
  const { user } = await checkCredentials(
    { userId: approval.userId, secret: approval.pin, branchId },
    { deviceName: meta?.deviceName ?? null, ip: meta?.ip ?? null, purpose: "approval" },
  );
  const ubr = await prisma.userBranchRole.findUnique({
    where: { userId_branchId: { userId: user.id, branchId } },
    include: { role: { include: { permissions: true } } },
  });
  const grant = ubr?.role.permissions.find((p) => p.permission === permission);
  if (!grant || grant.scope !== "ALL") {
    throw forbidden(`${user.displayName} không có quyền duyệt thao tác này`);
  }
  return { id: user.id, name: user.displayName };
}

/** Danh sách người có thể duyệt một quyền (cho hộp thoại nhập PIN quản lý). */
export async function approversFor(branchId: string, permission: string) {
  const rows = await prisma.userBranchRole.findMany({
    where: {
      branchId,
      user: { active: true, deletedAt: null },
      role: { deletedAt: null, permissions: { some: { permission, scope: "ALL" } } },
    },
    include: { user: true, role: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    userId: r.userId,
    name: r.user.displayName,
    roleName: r.role.name,
    loginMethod: r.user.loginMethod,
  }));
}
