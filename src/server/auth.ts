import { workplace } from "@/modules/auth/branch-access";
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { AppError, forbidden, unauthorized } from "@/lib/errors";
import {
  findSession,
  isAppToken,
  SESSION_COOKIE,
  DEVICE_COOKIE,
  type SessionUser,
} from "@/modules/auth/session";
import { checkCredentials } from "@/modules/auth/login";
import {
  isAdmin,
  isPosOnly,
  P,
  roleAllowsPermission,
  type Scope,
} from "@/modules/auth/permissions";
import type { AuditActor } from "@/modules/audit/audit";

// Kiểm tra đăng nhập và quyền phía máy chủ (0.3.6). Mọi thao tác đều đi qua đây;
// giao diện ẩn nút chỉ để gọn mắt, không thay cho việc kiểm tra ở máy chủ.

export function tokenFrom(
  authorization: string | null,
  cookieValue: string | undefined,
): string | null {
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7).trim() || null;
  return isAppToken(cookieValue) ? null : (cookieValue ?? null);
}

// Flutter dùng X-Client: app khi lấy danh sách/đăng nhập và Bearer cho các yêu cầu sau.
// Trình duyệt gửi Origin hoặc Sec-Fetch-Mode cả khi tự thêm X-Client.
function fromBrowser(headers: Headers) {
  return headers.has("origin") || headers.has("sec-fetch-mode") || headers.has("sec-fetch-site");
}

export function isAppRequest(req: Request) {
  return req.headers.get("x-client") === "app" && !fromBrowser(req.headers);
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

export function requestCookie(req: Request, key: string) {
  return parseCookies(req.headers.get("cookie"))[key];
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
  const meta = buildMeta(
    (n) => req.headers.get(n),
    (n) => cookies[n],
  );
  if (isAppToken(meta.token) && fromBrowser(req.headers)) meta.token = null;
  return meta;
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
  return isAppToken(meta.token) ? null : findSession(meta.token);
}

export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw unauthorized();
  return u;
}

/** Dùng trong trang: chưa đăng nhập thì chuyển về màn đăng nhập. */
export async function pageUser(area: "pos" | "admin" | "other" = "admin"): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/dang-nhap");
  // Kiểm tra tại từng trang vì Next có thể giữ lại layout khi điều hướng.
  if (area !== "pos" && isPosOnly(u.roleCode)) redirect("/thu-ngan");
  if (area === "admin" && !isAdmin(u.roleCode)) redirect("/khong-co-quyen");
  return u;
}

/** Dùng trong trang: thiếu quyền thì hiện trang báo không có quyền. */
export async function pageUserWith(
  permission: string,
  area?: "pos" | "other",
): Promise<SessionUser> {
  const u = await pageUser(area);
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

// Duyệt PIN để sửa giá tại quầy hoặc ẩn món tại bếp không cấp quyền quản trị thực đơn.
// Cùng quy tắc cho danh sách chọn người duyệt và lúc xác nhận PIN.
function canApprove(
  role: {
    code: string | null;
    deletedAt: Date | null;
    permissions: { permission: string; scope: string }[];
  },
  permission: string,
) {
  const required = role.code === "MANAGER" && permission === P.MENU ? P.PRICE_EDIT : permission;
  return (
    !role.deletedAt &&
    roleAllowsPermission(role.code, required) &&
    role.permissions.some((p) => p.permission === required && p.scope === "ALL")
  );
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
  if (!ubr || !canApprove(ubr.role, permission)) {
    throw forbidden(`${user.displayName} không có quyền duyệt thao tác này`);
  }
  return { id: user.id, name: user.displayName };
}

/** Danh sách người có thể duyệt một quyền (cho hộp thoại nhập PIN quản lý). */
export async function approversFor(branchId: string, permission: string) {
  const rows = await prisma.userBranchRole.findMany({
    where: {
      ...workplace(branchId),
      user: { active: true, deletedAt: null },
      role: {
        branchId,
        deletedAt: null,
        permissions: {
          some: {
            permission: { in: permission === P.MENU ? [P.MENU, P.PRICE_EDIT] : [permission] },
            scope: "ALL",
          },
        },
      },
    },
    include: {
      user: { select: { displayName: true, loginMethod: true } },
      role: { include: { permissions: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  return rows
    .filter((r) => canApprove(r.role, permission))
    .map((r) => ({
      userId: r.userId,
      name: r.user.displayName,
      roleName: r.role.name,
      loginMethod: r.user.loginMethod,
    }));
}
