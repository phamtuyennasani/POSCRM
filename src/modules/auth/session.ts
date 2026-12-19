import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/modules/audit/audit";
import { getSetting } from "@/modules/settings/settings";
import { outsideLoginHours } from "./hours";
import { P, type Grants, type Scope } from "./permissions";

// Phiên đăng nhập lưu trong MySQL (0.3.2). Trình duyệt giữ mã phiên trong cookie chỉ máy chủ
// đọc được; ứng dụng phục vụ (GĐ7) gửi mã phiên qua tiêu đề Authorization: Bearer (0.3.10).
// Chỉ lưu SHA-256 của mã phiên, lộ cơ sở dữ liệu không dùng lại được phiên.

export const SESSION_COOKIE = "poscrm_sid";
export const DEVICE_COOKIE = "poscrm_device";

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface SessionUser {
  sessionId: string;
  userId: string;
  username: string;
  displayName: string;
  loginMethod: "PIN" | "PASSWORD";
  ownDataOnly: boolean;
  branchId: string;
  branchCode: string;
  branchName: string;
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
  deviceName?: string | null;
  userAgent?: string | null;
  ip?: string | null;
}) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + opts.hours * 3600_000);
  const session = await prisma.session.create({
    data: {
      tokenHash: hashToken(token),
      userId: opts.userId,
      branchId: opts.branchId,
      deviceName: opts.deviceName?.slice(0, 100) ?? null,
      userAgent: opts.userAgent?.slice(0, 255) ?? null,
      ip: opts.ip?.slice(0, 64) ?? null,
      expiresAt,
    },
  });
  return { token, session };
}

/** Tra phiên theo mã; hết hạn, bị thu hồi, người dùng ngừng hoặc đang bị khóa thì trả null. */
export async function findSession(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const s = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: true,
      branch: true,
    },
  });
  if (!s || s.revokedAt || s.expiresAt <= new Date()) return null;
  if (!s.branch.active || s.branch.deletedAt || !s.user.active || s.user.deletedAt) return null;
  const ubr = await prisma.userBranchRole.findUnique({
    where: { userId_branchId: { userId: s.userId, branchId: s.branchId } },
    include: { role: { include: { permissions: true } } },
  });
  if (!ubr || ubr.role.deletedAt || ubr.role.branchId !== s.branchId) return null;

  // Hết giờ được đăng nhập (1B.6.1): kết thúc phiên ngay ở thao tác kế tiếp.
  if (
    s.user.loginFrom &&
    s.user.loginTo &&
    outsideLoginHours(
      s.user,
      ubr.role.code,
      new Date(),
      await getSetting(s.branchId, "day.timezone"),
    )
  ) {
    await prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
    await writeAudit(
      prisma,
      {
        branchId: s.branchId,
        userId: s.userId,
        userName: s.user.displayName,
        deviceName: s.deviceName,
        ip: null,
      },
      {
        action: "auth.logout",
        entityType: "user",
        entityId: s.userId,
        entityLabel: ubr.role.name,
        reason: `Hết giờ được đăng nhập (${s.user.loginFrom} đến ${s.user.loginTo})`,
      },
    );
    return null;
  }

  const grants: Grants = {};
  for (const p of ubr.role.permissions) grants[p.permission] = p.scope as Scope;
  // "Chỉ xem giao dịch và báo cáo của chính mình" (1B.6.2): hạ quyền xem báo cáo xuống
  // "chỉ ca của mình"; không cấp thêm quyền, không áp dụng cho chủ quán.
  if (s.user.ownDataOnly && ubr.role.code !== "OWNER" && grants[P.REPORT] === "ALL") {
    grants[P.REPORT] = "OWN";
  }

  // Gia hạn phiên trượt: cập nhật tối đa 5 phút một lần để không ghi liên tục.
  const now = Date.now();
  if (now - s.lastSeenAt.getTime() > 5 * 60_000) {
    const lifetime = s.expiresAt.getTime() - s.createdAt.getTime();
    await prisma.session.update({
      where: { id: s.id },
      data: { lastSeenAt: new Date(now), expiresAt: new Date(now + Math.max(lifetime, 3600_000)) },
    });
  }

  return {
    sessionId: s.id,
    userId: s.userId,
    username: s.user.username,
    displayName: s.user.displayName,
    loginMethod: s.user.loginMethod,
    ownDataOnly: s.user.ownDataOnly,
    branchId: s.branchId,
    branchCode: s.branch.code,
    branchName: s.branch.name,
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

export async function revokeUserSessions(userId: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
