import "server-only";
import { mainBranchId } from "@/modules/extensions/main-branch";
import { prisma } from "@/lib/db";
import { AppError, badRequest } from "@/lib/errors";
import { createKeyedGate } from "@/lib/gate";
import { getSettings } from "@/modules/settings/settings";
import { writeAudit } from "@/modules/audit/audit";
import { verifySecret } from "./password";
import { workplace } from "./branch-access";
import { createSession } from "./session";
import { loginHoursText, outsideLoginHours } from "./hours";

// Đăng nhập (0.3.2), khóa tạm sau nhiều lần nhập sai (0.3.4), giờ được đăng nhập (1B.6.1).

export interface LoginInput {
  client?: "web" | "app";
  userId?: string;
  username?: string;
  secret: string; // PIN hoặc mật khẩu
  branchId?: string;
  branchCode?: string;
  deviceName?: string | null;
  userAgent?: string | null;
  ip?: string | null;
  deviceId?: string | null;
}

export class LoginError extends AppError {}

/** Thông tin của quán khi chưa biết tài khoản: lấy chi nhánh chính. */
export async function defaultBranch() {
  const main = await mainBranchId();
  const b = main ? await prisma.branch.findUnique({ where: { id: main } }) : null;
  if (!b)
    throw new AppError(
      "INTERNAL",
      "Chưa có chi nhánh nào. Chạy lệnh pnpm db:seed để tạo dữ liệu ban đầu.",
    );
  return b;
}

// Mỗi tài khoản chỉ kiểm tra một mã tại một thời điểm. Gửi nhiều mã cùng lúc thì mã sau vẫn thấy số lần
// sai của mã trước, nên không dò được PIN bằng cách gửi dồn. Để ở globalThis vì Next có thể nạp module
// này nhiều bản.
const g = globalThis as unknown as { __poscrmLoginGate?: ReturnType<typeof createKeyedGate> };
const oneAtATime = (g.__poscrmLoginGate ??= createKeyedGate(10_000));

interface CredentialInput {
  userId?: string;
  username?: string;
  secret: string;
  branchId: string;
}
interface CredentialMeta {
  deviceName?: string | null;
  ip?: string | null;
  purpose: "login" | "approval";
}

/**
 * Kiểm tra PIN hoặc mật khẩu của một người dùng, có tính lần sai và khóa tạm.
 * Dùng chung cho đăng nhập và cho hộp thoại "nhập PIN quản lý để duyệt".
 */
export async function checkCredentials(input: CredentialInput, meta: CredentialMeta) {
  if (!input.secret) throw badRequest("Chưa nhập mã PIN hoặc mật khẩu");
  const found = await prisma.user.findFirst({
    where: input.userId
      ? { id: input.userId }
      : { username: input.username?.trim().toLowerCase() ?? "" },
    select: { id: true },
  });
  if (!found) throw new LoginError("UNAUTHORIZED", "Tên đăng nhập hoặc mã PIN không đúng");
  return oneAtATime(found.id, () => checkUser(found.id, input, meta));
}

async function checkUser(userId: string, input: CredentialInput, meta: CredentialMeta) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.active || user.deletedAt) {
    throw new LoginError("UNAUTHORIZED", "Tên đăng nhập hoặc mã PIN không đúng");
  }
  if (
    !(await prisma.userBranchRole.findFirst({
      where: {
        ...workplace(input.branchId),
        userId: user.id,
        role: { branchId: input.branchId, deletedAt: null },
        branch: { active: true, deletedAt: null },
      },
      select: { userId: true },
    }))
  )
    throw new LoginError(
      "FORBIDDEN",
      "Tài khoản chưa được phân công tại chi nhánh này. Liên hệ admin để kiểm tra.",
    );
  if (
    await prisma.employee.findFirst({
      where: { branchId: input.branchId, userId: user.id, leftOn: { not: null } },
    })
  )
    throw new LoginError("UNAUTHORIZED", "Tài khoản nhân viên đã nghỉ việc");
  const settings = await getSettings(input.branchId);
  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000);
    throw new LoginError(
      "LOCKED",
      `${user.displayName} đang bị khóa tạm do nhập sai nhiều lần. Thử lại sau ${minutes} phút hoặc nhờ quản lý mở khóa.`,
      {
        lockedUntil: user.lockedUntil,
      },
    );
  }

  const stored = user.loginMethod === "PASSWORD" ? user.passwordHash : user.pinHash;
  const ok = await verifySecret(stored, input.secret);
  const actor = {
    branchId: input.branchId,
    userId: user.id,
    userName: user.displayName,
    deviceName: meta.deviceName,
    ip: meta.ip,
  };

  if (!ok) {
    const failed = user.failedAttempts + 1;
    const max = settings["auth.maxFailedAttempts"];
    const lock = failed >= max;
    const lockedUntil = lock
      ? new Date(now.getTime() + settings["auth.lockMinutes"] * 60_000)
      : null;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedAttempts: lock ? 0 : failed, lockedUntil },
    });
    await writeAudit(prisma, actor, {
      action: lock ? "auth.locked" : "auth.login_failed",
      entityType: "user",
      entityId: user.id,
      entityLabel: `Người dùng ${user.displayName}`,
      before: { lan_sai: user.failedAttempts },
      after: lock ? { lan_sai: failed, khoa_den: lockedUntil } : { lan_sai: failed },
      reason: meta.purpose === "approval" ? "Nhập PIN duyệt" : null,
    });
    if (lock) {
      throw new LoginError(
        "LOCKED",
        `Nhập sai ${failed} lần. ${user.displayName} bị khóa tạm ${settings["auth.lockMinutes"]} phút.`,
      );
    }
    const label = user.loginMethod === "PASSWORD" ? "Mật khẩu" : "Mã PIN";
    throw new LoginError(
      "UNAUTHORIZED",
      `${label} không đúng. Còn ${max - failed} lần thử trước khi bị khóa tạm.`,
    );
  }

  if (user.failedAttempts > 0 || user.lockedUntil) {
    await prisma.user.update({
      where: { id: user.id },
      data: { failedAttempts: 0, lockedUntil: null },
    });
  }

  // Giờ được đăng nhập (1B.6.1): áp cho đăng nhập, mở khóa và nhập PIN duyệt. Chủ quán không bị giới hạn.
  if (user.loginFrom && user.loginTo) {
    const ubr = await prisma.userBranchRole.findUnique({
      where: { userId_branchId: { userId: user.id, branchId: input.branchId } },
      include: { role: true },
    });
    if (outsideLoginHours(user, ubr?.role.code, now, settings["day.timezone"])) {
      await writeAudit(prisma, actor, {
        action: "auth.outside_hours",
        entityType: "user",
        entityId: user.id,
        entityLabel: `Người dùng ${user.displayName}`,
        after: { gio_duoc_vao: loginHoursText(user) },
        reason: meta.purpose === "approval" ? "Nhập PIN duyệt" : null,
      });
      throw new LoginError(
        "FORBIDDEN",
        meta.purpose === "approval"
          ? `Ngoài giờ được vào của ${user.displayName} (${user.loginFrom} đến ${user.loginTo}), mã PIN không dùng để duyệt được`
          : `${user.displayName} chỉ được đăng nhập từ ${user.loginFrom} đến ${user.loginTo}`,
      );
    }
  }
  return { user, settings };
}

// Tên đăng nhập là duy nhất. Không lấy chi nhánh đầu tiên của hệ thống cho nhân viên.
export async function homeBranch(input: Pick<LoginInput, "userId" | "username">) {
  const account = input.userId
    ? { userId: input.userId }
    : { user: { username: input.username?.trim().toLowerCase() ?? "" } };
  const [places, main] = await Promise.all([
    prisma.branch.findMany({
      where: {
        active: true,
        deletedAt: null,
        userRoles: { some: { ...account, role: { deletedAt: null } } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    mainBranchId(),
  ]);
  // Chủ quán có nhiều chi nhánh thì vào chi nhánh chính
  const branch = places.find((b) => b.id === main) ?? places[0];
  if (!branch) throw new LoginError("UNAUTHORIZED", "Tên đăng nhập hoặc mã PIN không đúng");
  return branch;
}
export async function login(input: LoginInput) {
  const branch = input.branchCode
    ? await prisma.branch.findUnique({ where: { code: input.branchCode } })
    : input.branchId
      ? await prisma.branch.findUnique({ where: { id: input.branchId } })
      : await homeBranch(input);
  if (!branch || branch.deletedAt || !branch.active)
    throw new LoginError("UNAUTHORIZED", "Không tìm thấy nơi làm việc hoặc tài khoản");
  const { user, settings } = await checkCredentials(
    { userId: input.userId, username: input.username, secret: input.secret, branchId: branch.id },
    { deviceName: input.deviceName, ip: input.ip, purpose: "login" },
  );
  const ubr = await prisma.userBranchRole.findUnique({
    where: { userId_branchId: { userId: user.id, branchId: branch.id } },
    include: { role: true },
  });
  if (
    !branch.active ||
    branch.deletedAt ||
    !ubr ||
    ubr.role.deletedAt ||
    ubr.role.branchId !== branch.id
  )
    throw new LoginError("FORBIDDEN", `${user.displayName} chưa được gán vai trò ở chi nhánh này`);

  if (ubr.role.code === "WAITER" && input.client !== "app") {
    throw new LoginError("FORBIDDEN", "Tài khoản Phục vụ chỉ đăng nhập trên ứng dụng Phục vụ.");
  }
  if (input.client === "app" && ubr.role.code !== "WAITER")
    throw new LoginError("FORBIDDEN", "Vai trò này đăng nhập trên web PosCRM.");
  const { token, session } = await createSession({
    client: input.client,
    userId: user.id,
    branchId: branch.id,
    hours: settings["auth.sessionHours"],
    deviceName: input.deviceName,
    userAgent: input.userAgent,
    ip: input.ip,
    deviceId: input.deviceId,
  });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await writeAudit(
    prisma,
    {
      branchId: branch.id,
      userId: user.id,
      userName: user.displayName,
      deviceName: input.deviceName,
      ip: input.ip,
    },
    {
      action: "auth.login",
      entityType: "user",
      entityId: user.id,
      entityLabel: ubr.role.name,
      after: { ket_qua: "Thành công" },
    },
  );
  return { token, session, user, role: ubr.role };
}
