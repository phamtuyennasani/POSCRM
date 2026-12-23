import { workplace } from "@/modules/auth/branch-access";
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/modules/audit/audit";
import { getSetting } from "@/modules/settings/settings";
import { outsideLoginHours } from "./hours";
import { P, effectivePermissions, type Grants, type Scope } from "./permissions";

// Phiên đăng nhập lưu trong MySQL (0.3.2). Trình duyệt giữ mã phiên trong cookie chỉ máy chủ
// đọc được; ứng dụng phục vụ (GĐ7) gửi mã phiên qua tiêu đề Authorization: Bearer (0.3.10).
// Chỉ lưu SHA-256 của mã phiên, lộ cơ sở dữ liệu không dùng lại được phiên.

export const SESSION_COOKIE = "poscrm_sid";
export const DEVICE_COOKIE = "poscrm_device";

// Tiền tố là một phần của mã được băm trong CSDL. Phiên app không thể đổi thành cookie web.
const APP_PREFIX = "app.";
export function isAppToken(token: string | null | undefined) {
  return token?.startsWith(APP_PREFIX) ?? false;
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface SessionUser {
  sessionId: string;
  dutyManager?: { id: string; name: string };
  userId: string;
  username: string;
  displayName: string;
  loginMethod: "PIN" | "PASSWORD";
  ownDataOnly: boolean;
  branchId: string;
  branchCode: string;
  branchName: string;
  /** Chi nhánh của phiên đăng nhập; khác `branchId` khi trang Quản lý đang xem chi nhánh khác. */
  sessionBranchId?: string;
  roleId: string;
  roleName: string;
  roleCode: string | null;
  grants: Grants;
  deviceName: string | null;
  expiresAt: Date;
}

export async function createSession(opts: {
  userId: string;
  branchId: string;
  hours: number;
  client?: "app" | "web";
  deviceName?: string | null;
  userAgent?: string | null;
  ip?: string | null;
  deviceId?: string | null;
}) {
  const token = (opts.client === "app" ? APP_PREFIX : "") + newToken();
  const expiresAt = new Date(Date.now() + opts.hours * 3600_000);
  const session = await prisma.session.create({
    data: {
      tokenHash: hashToken(token),
      userId: opts.userId,
      branchId: opts.branchId,
      deviceName: opts.deviceName?.slice(0, 100) ?? null,
      userAgent: opts.userAgent?.slice(0, 255) ?? null,
      ip: opts.ip?.slice(0, 64) ?? null,
      deviceId: opts.deviceId ?? null,
      expiresAt,
    },
  });
  return { token, session };
}

/** Phiên đã khóa chỉ được tra để hiện màn khóa và xác minh người mở lại. */
export function findSession(token: string | null | undefined) {
  return resolveSession(token, false);
}

export const DUTY_LOCK_PREFIX = "duty.";
export function findLockedDuty(token: string | null | undefined) {
  return resolveSession(token?.startsWith(DUTY_LOCK_PREFIX) ? token : null, true);
}

export function hasCounterAccess(role: { permissions: { permission: string; scope: string }[] }) {
  return [P.ORDER, P.PAYMENT].every((key) =>
    role.permissions.some((p) => p.permission === key && p.scope === "ALL"),
  );
}

async function resolveSession(
  token: string | null | undefined,
  locked: boolean,
): Promise<SessionUser | null> {
  if (!token) return null;
  const s = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { branch: true },
  });
  const at = new Date();
  if (!s || s.revokedAt || s.expiresAt <= at || !!s.dutyLockedAt !== locked) return null;
  if (!s.branch.active || s.branch.deletedAt || (locked && !s.dutyCashierId)) return null;
  const ids = s.dutyCashierId ? [s.userId, s.dutyCashierId] : [s.userId];
  const accounts = await prisma.userBranchRole.findMany({
    where: {
      userId: { in: ids },
      ...workplace(s.branchId),
      user: { active: true, deletedAt: null },
      role: { deletedAt: null, branchId: s.branchId },
    },
    include: { user: true, role: { include: { permissions: true } } },
  });
  const owner = accounts.find((a) => a.userId === s.userId);
  const ubr = accounts.find((a) => a.userId === (s.dutyCashierId ?? s.userId));
  if (!owner || !ubr || (ubr.role.code === "WAITER") !== isAppToken(token)) return null;
  // Không bao giờ tự trả quyền quản lý khi mất quyền, ngừng tài khoản hoặc đổi vai trò.
  if (
    s.dutyCashierId &&
    (owner.role.code !== "MANAGER" ||
      owner.user.loginMethod !== "PIN" ||
      ubr.role.code !== "CASHIER" ||
      !hasCounterAccess(ubr.role) ||
      !hasCounterAccess(owner.role) ||
      (ubr.user.lockedUntil && ubr.user.lockedUntil > at))
  )
    return null;

  for (const { user, role } of accounts) {
    if (
      !user.loginFrom ||
      !user.loginTo ||
      !outsideLoginHours(user, role.code, at, await getSetting(s.branchId, "day.timezone"))
    )
      continue;
    await revokeSession(s.id);
    await writeAudit(
      prisma,
      {
        branchId: s.branchId,
        userId: user.id,
        userName: user.displayName,
        deviceName: s.deviceName,
        ip: null,
      },
      {
        action: "auth.logout",
        entityType: "user",
        entityId: user.id,
        entityLabel: role.name,
        reason: `Hết giờ được đăng nhập (${user.loginFrom} đến ${user.loginTo})`,
      },
    );
    return null;
  }

  const { user } = ubr;
  const grants: Grants = {};
  for (const p of effectivePermissions(ubr.role)) grants[p.permission] = p.scope as Scope;
  // "Chỉ xem giao dịch và báo cáo của chính mình" (1B.6.2): hạ quyền xem báo cáo xuống
  // "chỉ ca của mình"; không cấp thêm quyền, không áp dụng cho chủ quán.
  if (user.ownDataOnly && ubr.role.code !== "OWNER" && grants[P.REPORT] === "ALL") {
    grants[P.REPORT] = "OWN";
  }

  // Gia hạn phiên trượt: cập nhật tối đa 5 phút một lần để không ghi liên tục.
  const now = Date.now();
  if (!locked && now - s.lastSeenAt.getTime() > 5 * 60_000) {
    // Mỗi lần gia hạn thêm đúng thời hạn của phiên, tính từ lần dùng trước (không tính từ lúc đăng nhập,
    // vì cách đó làm phiên dài thêm mãi) và không quá số giờ trong cài đặt.
    const hours = await getSetting(s.branchId, "auth.sessionHours");
    const lifetime = Math.min(s.expiresAt.getTime() - s.lastSeenAt.getTime(), hours * 3600_000);
    await prisma.session.update({
      where: { id: s.id },
      data: { lastSeenAt: new Date(now), expiresAt: new Date(now + Math.max(lifetime, 3600_000)) },
    });
  }

  return {
    sessionId: s.id,
    userId: user.id,
    dutyManager: s.dutyCashierId ? { id: owner.userId, name: owner.user.displayName } : undefined,
    username: user.username,
    displayName: user.displayName,
    loginMethod: user.loginMethod,
    ownDataOnly: user.ownDataOnly,
    branchId: s.branchId,
    branchCode: s.branch.code,
    branchName: s.branch.name,
    sessionBranchId: s.branchId,
    roleId: ubr.roleId,
    roleName: ubr.role.name,
    roleCode: ubr.role.code,
    grants,
    deviceName: s.deviceName,
    expiresAt: s.expiresAt,
  };
}

export async function revokeSession(sessionId: string) {
  await prisma.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
}

/** Đẩy một người ra khỏi mọi máy. `except` giữ lại phiên đang dùng để tự đổi mật khẩu của mình. */
export async function revokeUserSessions(userId: string, opts: { except?: string; db?: Tx } = {}) {
  await (opts.db ?? prisma).session.updateMany({
    where: {
      OR: [{ userId }, { dutyCashierId: userId }],
      revokedAt: null,
      ...(opts.except ? { id: { not: opts.except } } : {}),
    },
    data: { revokedAt: new Date() },
  });
}
