import { workplace } from "@/modules/auth/branch-access";
import "server-only";
import { prisma, transaction, type Tx } from "@/lib/db";
import { AppError, badRequest, conflict, forbidden, unauthorized } from "@/lib/errors";
import { writeAudit } from "@/modules/audit/audit";
import { getSetting } from "@/modules/settings/settings";
import type { Approval, RequestMeta } from "@/server/auth";
import { outsideLoginHours } from "./hours";
import { checkCredentials } from "./login";
import { P } from "./permissions";
import { isValidPin } from "./pin";
import {
  DUTY_LOCK_PREFIX,
  findLockedDuty,
  hashToken,
  hasCounterAccess,
  newToken,
  type SessionUser,
} from "./session";

// Chỉ phiên Quản lý đã xác thực tại quầy mới giao được quyền trực.
// Người duyệt luôn lấy từ phiên, tuyệt đối không tin mã quản lý do máy khách gửi.
function managerOf(user: SessionUser) {
  if (user.dutyManager) return user.dutyManager;
  if (
    user.roleCode !== "MANAGER" ||
    user.grants[P.ORDER] !== "ALL" ||
    user.grants[P.PAYMENT] !== "ALL"
  )
    throw forbidden();
  if (user.loginMethod !== "PIN")
    throw forbidden("Quản lý cần dùng tài khoản có mã PIN để giao quầy.");
  return { id: user.userId, name: user.displayName };
}

async function candidates(db: Tx | typeof prisma, branchId: string, id?: string) {
  const now = new Date();
  const [rows, left, zone] = await Promise.all([
    db.userBranchRole.findMany({
      where: {
        ...workplace(branchId),
        userId: id,
        role: { code: "CASHIER", branchId, deletedAt: null },
        user: {
          active: true,
          deletedAt: null,
          OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
        },
      },
      select: {
        userId: true,
        role: { select: { permissions: true } },
        user: { select: { displayName: true, username: true, loginFrom: true, loginTo: true } },
      },
      orderBy: { user: { displayName: "asc" } },
    }),
    db.employee.findMany({
      where: { branchId, userId: id ?? { not: null }, leftOn: { not: null } },
      select: { userId: true },
    }),
    getSetting(branchId, "day.timezone", db),
  ]);
  const departed = new Set(left.map((e) => e.userId));
  return rows
    .filter(
      (r) =>
        !departed.has(r.userId) &&
        hasCounterAccess(r.role) &&
        !outsideLoginHours(r.user, "CASHIER", now, zone),
    )
    .map((r) => ({ id: r.userId, name: r.user.displayName, username: r.user.username }));
}

export async function dutyOptions(user: SessionUser) {
  managerOf(user);
  return candidates(prisma, user.branchId);
}

type Transition =
  | { kind: "change"; cashierId: string | null }
  | { kind: "lock" }
  | { kind: "unlock"; userId: string };

async function transition(user: SessionUser, meta: RequestMeta, action: Transition) {
  const manager = managerOf(user);
  if (!meta.token) throw unauthorized();
  const oldHash = hashToken(meta.token);
  const current = user.dutyManager ? user.userId : null;
  const next =
    action.kind === "change"
      ? action.cashierId
      : action.kind === "unlock" && action.userId === manager.id
        ? null
        : current;
  const locking = action.kind === "lock";
  const token = (locking ? DUTY_LOCK_PREFIX : "") + newToken();
  const { sessionId, branchId } = user;
  return transaction(async (tx) => {
    // Đổi mã phiên trong cùng giao dịch với nhật ký. Hai thẻ đồng thời chỉ một thẻ thành công.
    const updated = await tx.session.updateMany({
      where: {
        id: sessionId,
        branchId,
        userId: manager.id,
        tokenHash: oldHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        dutyCashierId: current,
        dutyLockedAt: action.kind === "unlock" ? { not: null } : null,
      },
      data: {
        tokenHash: hashToken(token),
        dutyCashierId: next,
        dutyLockedAt: locking ? new Date() : null,
      },
    });
    if (!updated.count) throw conflict("Quầy đã đổi người hoặc hết phiên. Hãy tải lại trang.");
    const target = next && !locking ? (await candidates(tx, branchId, next))[0] : null;
    if (next && !locking && (!target || target.id !== next))
      throw forbidden("Thu ngân này không thể nhận quầy. Hãy chọn lại.");
    const who = next ? { id: next, name: target?.name ?? user.displayName } : manager;
    const actor = action.kind === "change" ? manager : who;
    const shift = await tx.shift.findFirst({
      where: { branchId, openSlot: 1 },
      select: { id: true },
    });
    await writeAudit(
      tx,
      {
        branchId,
        userId: actor.id,
        userName: actor.name,
        deviceName: meta.deviceName ?? user.deviceName,
        ip: meta.ip,
      },
      {
        action:
          action.kind === "change" ? "auth.duty" : locking ? "auth.duty_lock" : "auth.duty_unlock",
        entityType: shift ? "shift" : "session",
        entityId: shift?.id ?? sessionId,
        entityLabel: "Thu ngân trực ca",
        before: { nguoi_truc: user.displayName, ma_nguoi_truc: user.userId },
        after: {
          nguoi_truc: who.name,
          ma_nguoi_truc: who.id,
          quan_ly: manager.name,
          ma_quan_ly: manager.id,
          che_do: next ? "Thu ngân" : "Điều hành",
        },
        approvedBy: current && next !== current ? manager : null,
        sensitive: true,
      },
    );
    return { token, expiresAt: user.expiresAt };
  });
}

export async function changeDuty(
  user: SessionUser,
  meta: RequestMeta,
  input: {
    cashierId: string | null;
    currentCashierId: string | null;
  },
  approval: Approval | null,
) {
  const manager = managerOf(user);
  const current = user.dutyManager ? user.userId : null;
  if (input.currentCashierId !== current)
    throw conflict("Người trực đã thay đổi. Hãy tải lại trang.");
  if (current === input.cashierId) throw badRequest("Hãy chọn người trực khác.");
  if (current) {
    if (approval?.userId !== manager.id || !isValidPin(approval.pin))
      throw new AppError("APPROVAL_REQUIRED", "Cần PIN của quản lý đã giao quầy.");
    await checkCredentials(
      { userId: manager.id, secret: approval.pin, branchId: user.branchId },
      { purpose: "approval", deviceName: meta.deviceName, ip: meta.ip },
    );
  }
  return transition(user, meta, { kind: "change", cashierId: input.cashierId });
}

export function lockDuty(user: SessionUser, meta: RequestMeta) {
  if (!user.dutyManager) throw forbidden();
  return transition(user, meta, { kind: "lock" });
}

export async function unlockDuty(
  token: string,
  meta: RequestMeta,
  input: { userId?: string; branchId?: string; secret: string },
) {
  const user = await findLockedDuty(token);
  if (!user?.dutyManager)
    throw unauthorized("Phiên trực ca đã hết. Hãy đăng xuất rồi đăng nhập lại.");
  const { userId, branchId, secret } = input;
  if (branchId !== user.branchId || (userId !== user.userId && userId !== user.dutyManager.id))
    throw forbidden("Chỉ người trực hoặc quản lý đã giao quầy mới có thể mở khóa.");
  await checkCredentials(
    { userId, branchId, secret },
    { purpose: "login", deviceName: meta.deviceName, ip: meta.ip },
  );
  return transition(user, { ...meta, token }, { kind: "unlock", userId });
}
