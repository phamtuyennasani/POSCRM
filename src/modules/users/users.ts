import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, conflict, notFound, ruleViolation } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { hashSecret, isValidPassword, isValidPin } from "@/modules/auth/password";
import { requireBranchAdmin } from "@/modules/auth/branch-access";
import { isAdmin } from "@/modules/auth/permissions";
import { PIN_LENGTH } from "@/modules/auth/pin";
import { revokeUserSessions } from "@/modules/auth/session";

// Quản lý người dùng (0.3.8): thêm, sửa, ngừng, đổi PIN, mở khóa.

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ dạng HH:mm");

export const userInputSchema = z.object({
  displayName: z.string().trim().min(1, "Chưa nhập tên hiển thị").max(100),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9._-]{2,50}$/,
      "Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm, gạch (2–50 ký tự)",
    ),
  roleId: z.string().length(26, "Chưa chọn vai trò"),
  loginMethod: z.enum(["PIN", "PASSWORD"]).default("PIN"),
  secret: z.string().max(128).optional().nullable(), // PIN hoặc mật khẩu mới; để trống là giữ nguyên
  loginFrom: hhmm.nullable().optional(),
  loginTo: hhmm.nullable().optional(),
  ownDataOnly: z.boolean().default(false),
});

export type UserInput = z.infer<typeof userInputSchema>;

/** Giờ được đăng nhập: nhập đủ cả hai giờ hoặc để trống cả hai (1B.6.1). */
function checkHours(input: UserInput) {
  if (!!input.loginFrom !== !!input.loginTo)
    throw badRequest(
      "Nhập đủ giờ bắt đầu và giờ kết thúc, hoặc để trống cả hai nếu không giới hạn",
    );
  if (input.loginFrom && input.loginFrom === input.loginTo)
    throw badRequest("Giờ bắt đầu và giờ kết thúc phải khác nhau");
}

function checkSecret(method: "PIN" | "PASSWORD", secret: string) {
  if (method === "PIN" && !isValidPin(secret))
    throw badRequest(`Mã PIN phải gồm đúng ${PIN_LENGTH} chữ số`);
  if (method === "PASSWORD" && !isValidPassword(secret))
    throw badRequest("Mật khẩu phải dài ít nhất 8 ký tự");
}

function snapshot(
  u: {
    displayName: string;
    username: string;
    loginMethod: string;
    active: boolean;
    loginFrom: string | null;
    loginTo: string | null;
    ownDataOnly: boolean;
  },
  roleName?: string,
) {
  return {
    ten: u.displayName,
    ten_dang_nhap: u.username,
    vai_tro: roleName,
    dang_nhap_bang: u.loginMethod === "PIN" ? "PIN" : "Mật khẩu",
    gio_duoc_vao: u.loginFrom && u.loginTo ? `${u.loginFrom}–${u.loginTo}` : "Không giới hạn",
    chi_xem_cua_minh: u.ownDataOnly,
    dang_dung: u.active,
  };
}

async function roleInBranch(branchId: string, roleId: string) {
  const role = await prisma.role.findFirst({ where: { id: roleId, branchId, deletedAt: null } });
  if (!role) throw badRequest("Vai trò không tồn tại");
  return role;
}

/**
 * Người dùng của các chi nhánh đang xem, mỗi người ở mỗi chi nhánh một dòng vì vai trò đặt riêng từng nơi:
 * chủ quán của hai chi nhánh hiện hai dòng.
 */
export async function listUsersOf(branchIds: string[]) {
  const rows = await prisma.user.findMany({
    where: { deletedAt: null, branchRoles: { some: { branchId: { in: branchIds } } } },
    include: {
      branchRoles: { where: { branchId: { in: branchIds } }, include: { role: true } },
    },
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
  });
  const now = new Date();
  return rows.flatMap((u) =>
    u.branchRoles.map((r) => ({
      id: u.id,
      branchId: r.branchId,
      displayName: u.displayName,
      username: u.username,
      loginMethod: u.loginMethod,
      active: u.active,
      roleId: r.roleId,
      roleName: r.role.name,
      roleCode: r.role.code,
      loginFrom: u.loginFrom,
      loginTo: u.loginTo,
      ownDataOnly: u.ownDataOnly,
      lastLoginAt: u.lastLoginAt,
      lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil : null,
    })),
  );
}

export async function createUser(actor: AuditActor, input: UserInput) {
  checkHours(input);
  const role = await roleInBranch(actor.branchId, input.roleId);
  if (!input.secret)
    throw badRequest(input.loginMethod === "PIN" ? "Chưa nhập mã PIN" : "Chưa nhập mật khẩu");
  checkSecret(input.loginMethod, input.secret);
  if (await prisma.user.findUnique({ where: { username: input.username } })) {
    throw conflict(`Tên đăng nhập "${input.username}" đã có người dùng`);
  }
  const hashed = await hashSecret(input.secret);
  return transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        username: input.username,
        displayName: input.displayName,
        loginMethod: input.loginMethod,
        pinHash: input.loginMethod === "PIN" ? hashed : null,
        passwordHash: input.loginMethod === "PASSWORD" ? hashed : null,
        loginFrom: input.loginFrom && input.loginTo ? input.loginFrom : null,
        loginTo: input.loginFrom && input.loginTo ? input.loginTo : null,
        ownDataOnly: input.ownDataOnly,
      },
    });
    await tx.userBranchRole.create({
      data: { userId: user.id, branchId: actor.branchId, roleId: role.id },
    });
    await writeAudit(tx, actor, {
      action: "user.create",
      entityType: "user",
      entityId: user.id,
      entityLabel: `Người dùng ${user.displayName}`,
      after: snapshot(user, role.name),
    });
    return user;
  });
}

// Mật khẩu, trạng thái và khóa đăng nhập được lưu chung cho mọi cơ sở.
// Tính cả chi nhánh đã tắt: chủ quán tắt một nơi rồi vẫn phải sửa được tài khoản của mình và của người cùng quản trị.
async function requireAccountScope(actor: AuditActor, roles: { branchId: string }[]) {
  if (roles.length > 1)
    await requireBranchAdmin(
      prisma,
      actor.userId,
      roles.map((r) => r.branchId),
      { includeOff: true },
    );
}

/** `sessionId` là phiên của người đang sửa: tự đổi mật khẩu của mình thì không bị đăng xuất máy này. */
export async function updateUser(
  actor: AuditActor,
  id: string,
  input: UserInput,
  sessionId?: string,
) {
  const existing = await prisma.user.findFirst({
    where: { id, deletedAt: null, branchRoles: { some: { branchId: actor.branchId } } },
    include: { branchRoles: { include: { role: true } } },
  });
  if (!existing) throw notFound("Không tìm thấy người dùng");
  await requireAccountScope(actor, existing.branchRoles);
  checkHours(input);
  const role = await roleInBranch(actor.branchId, input.roleId);
  const oldRole = existing.branchRoles.find((r) => r.branchId === actor.branchId)?.role;
  if (existing.branchRoles.length > 1 && !existing.branchRoles.every((r) => isAdmin(r.role.code)))
    throw ruleViolation(
      "Hãy chọn một nơi làm việc trong mục Chuyển nhân viên trước khi sửa tài khoản.",
    );
  if (existing.branchRoles.length > 1 && !isAdmin(role.code))
    throw ruleViolation(
      "Tài khoản quản trị nhiều chi nhánh không thể đổi thành nhân viên tại một cơ sở.",
    );
  if (oldRole?.code === "OWNER" && role.code !== "OWNER")
    await assertAnotherOwner(actor.branchId, id);
  if (
    input.username !== existing.username &&
    (await prisma.user.findUnique({ where: { username: input.username } }))
  ) {
    throw conflict(`Tên đăng nhập "${input.username}" đã có người dùng`);
  }
  const methodChanged = input.loginMethod !== existing.loginMethod;
  if (methodChanged && !input.secret)
    throw badRequest("Đổi cách đăng nhập thì phải đặt PIN hoặc mật khẩu mới");
  if (input.secret) checkSecret(input.loginMethod, input.secret);
  const hashed = input.secret ? await hashSecret(input.secret) : null;
  return transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id },
      data: {
        username: input.username,
        displayName: input.displayName,
        loginMethod: input.loginMethod,
        ...(hashed
          ? input.loginMethod === "PIN"
            ? { pinHash: hashed, passwordHash: null }
            : { passwordHash: hashed, pinHash: null }
          : {}),
        loginFrom: input.loginFrom && input.loginTo ? input.loginFrom : null,
        loginTo: input.loginFrom && input.loginTo ? input.loginTo : null,
        ownDataOnly: input.ownDataOnly,
      },
    });
    await tx.userBranchRole.update({
      where: { userId_branchId: { userId: id, branchId: actor.branchId } },
      data: { roleId: role.id },
    });
    const before = snapshot(existing, oldRole?.name);
    const after = snapshot(user, role.name);
    if (hashed)
      (after as Record<string, unknown>).doi_ma =
        input.loginMethod === "PIN" ? "Đã đổi PIN" : "Đã đổi mật khẩu";
    await writeAudit(tx, actor, {
      action: hashed ? "user.update_secret" : "user.update",
      entityType: "user",
      entityId: id,
      entityLabel: `Người dùng ${user.displayName}`,
      before,
      after,
    });
    // Đổi PIN hoặc mật khẩu thì máy đang đăng nhập bằng mã cũ phải đăng nhập lại (mất điện thoại, lộ mã).
    if (hashed) await revokeUserSessions(id, { except: sessionId, db: tx });
    return user;
  });
}

async function assertAnotherOwner(branchId: string, exceptUserId: string) {
  const owners = await prisma.userBranchRole.count({
    where: {
      branchId,
      userId: { not: exceptUserId },
      role: { code: "OWNER" },
      user: { active: true, deletedAt: null },
    },
  });
  if (owners === 0) throw ruleViolation("Quán phải còn ít nhất một chủ quán đang dùng");
}

export async function setUserActive(actor: AuditActor, id: string, active: boolean) {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null, branchRoles: { some: { branchId: actor.branchId } } },
    include: { branchRoles: { include: { role: true } } },
  });
  if (!user) throw notFound("Không tìm thấy người dùng");
  await requireAccountScope(actor, user.branchRoles);
  if (!active) {
    if (id === actor.userId) throw ruleViolation("Không tự ngừng tài khoản của chính mình");
    for (const r of user.branchRoles)
      if (isAdmin(r.role.code)) await assertAnotherOwner(r.branchId, id);
  }
  await prisma.user.update({
    where: { id, branchRoles: { some: { branchId: actor.branchId } } },
    data: { active },
  });
  if (!active) await revokeUserSessions(id);
  await writeAudit(prisma, actor, {
    action: active ? "user.activate" : "user.deactivate",
    entityType: "user",
    entityId: id,
    entityLabel: `Người dùng ${user.displayName}`,
    before: { dang_dung: user.active },
    after: { dang_dung: active },
  });
}

export async function unlockUser(actor: AuditActor, id: string) {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null, branchRoles: { some: { branchId: actor.branchId } } },
    select: { displayName: true, lockedUntil: true, branchRoles: { select: { branchId: true } } },
  });
  if (!user) throw notFound("Không tìm thấy người dùng");
  await requireAccountScope(actor, user.branchRoles);
  await prisma.user.update({
    where: { id, branchRoles: { some: { branchId: actor.branchId } } },
    data: { lockedUntil: null, failedAttempts: 0 },
  });
  await writeAudit(prisma, actor, {
    action: "user.unlock",
    entityType: "user",
    entityId: id,
    entityLabel: `Người dùng ${user.displayName}`,
    before: { khoa_den: user.lockedUntil },
    after: { khoa_den: null },
  });
}
