import { workplace } from "@/modules/auth/branch-access";
import "server-only";
import { shopOrigin } from "@/modules/access/zone";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { listenerCount } from "@/modules/realtime/bus";
import { shiftStatus } from "@/modules/shifts/shifts";
import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import { DUTY_LOCK_PREFIX, findLockedDuty, type SessionUser } from "./session";

// Khóa thường dùng gợi ý có chữ ký. Khóa quầy dùng mã một lần, chỉ mở sau khi xác thực.
export const LOCK_COOKIE = "poscrm_lock";
function sign(text: string) {
  return createHmac("sha256", env().APP_SECRET)
    .update("screen-lock:" + text)
    .digest("base64url");
}
export function lockHint(user: Pick<SessionUser, "branchId" | "userId" | "expiresAt">) {
  const hint = [user.branchId, user.userId, user.expiresAt.getTime()].join(".");
  return hint + "." + sign(hint);
}

function readHint(value: string) {
  const [branchId, userId, until, proof, ...extra] = value.split(".");
  if (extra.length || !/^\d{13}$/.test(until) || Number(until) <= Date.now() || !proof) return null;
  const expected = Buffer.from(sign([branchId, userId, until].join(".")));
  const provided = Buffer.from(proof);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  return { branchId, userId };
}

export async function lockedScreen(value: string | undefined) {
  if (!value) return null;
  const locked = value.startsWith(DUTY_LOCK_PREFIX) ? await findLockedDuty(value) : null;
  const hint = locked ?? readHint(value);
  if (!hint) return null;
  const { branchId, userId } = hint;
  const manager = locked?.dutyManager;
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, active: true, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!branch) return null;
  const [users, backup, shift] = await Promise.all([
    loginUsers(branchId, false),
    prisma.outboxJob.findFirst({
      where: { branchId, type: "backup", status: { in: ["DONE", "FAILED"] } },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true, status: true },
    }),
    shiftStatus(branchId),
  ]);
  return {
    branch,
    userId,
    users: manager ? users.filter((u) => u.id === userId || u.id === manager.id) : users,
    duty: !!manager,
    qrAttendanceEnabled: qrAttendanceEnabled(),
    online: shopOrigin() !== null,
    status: {
      liveConnections: listenerCount(),
      lastBackup: backup
        ? { at: backup.updatedAt.toISOString(), ok: backup.status === "DONE" }
        : null,
      shift,
    },
  };
}

export async function loginUsers(branchId: string, app: boolean) {
  const rows = await prisma.userBranchRole.findMany({
    where: {
      ...workplace(branchId),
      user: { active: true, deletedAt: null },
      role: {
        branchId,
        deletedAt: null,
        ...(app ? { code: "WAITER" } : { OR: [{ code: null }, { code: { not: "WAITER" } }] }),
      },
    },
    select: {
      userId: true,
      user: { select: { displayName: true, loginMethod: true, lockedUntil: true } },
      role: { select: { code: true, name: true } },
    },
  });
  const order = ["CASHIER", "MANAGER", "KITCHEN", "OWNER"];
  rows.sort(
    (a, b) =>
      (order.indexOf(a.role.code ?? "") + 1 || 9) - (order.indexOf(b.role.code ?? "") + 1 || 9) ||
      a.user.displayName.localeCompare(b.user.displayName, "vi"),
  );
  const now = new Date();
  return rows.map((r) => ({
    id: r.userId,
    name: r.user.displayName,
    roleName: r.role.name,
    roleCode: r.role.code,
    loginMethod: r.user.loginMethod,
    locked: !!(r.user.lockedUntil && r.user.lockedUntil > now),
  }));
}
