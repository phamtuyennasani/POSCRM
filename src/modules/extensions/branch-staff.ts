import "server-only";
import type { Tx } from "@/lib/db";
import { businessDay } from "@/lib/business-day";
import { forbidden, ruleViolation } from "@/lib/errors";
import { getSetting } from "@/modules/settings/settings";
import { isAdmin } from "@/modules/auth/permissions";
import { requireBranchAdmin } from "@/modules/auth/branch-access";

type Move = { dest: string } & (
  { op: "assign"; userId: string; roleId: string } | { op: "moveStaff"; employeeId: string }
);

async function finishEmployment(tx: Tx, staff: { id: string; branchId: string }, today: string) {
  const { id: employeeId, branchId } = staff;
  const scheduled = await tx.schedule.count({
    where: {
      branchId,
      employeeId,
      OR: [{ day: { gte: today }, sheet: null }, { sheet: { status: "WORK", departed: null } }],
    },
  });
  if (scheduled)
    throw ruleViolation(
      "Nhân viên còn ca chưa làm hoặc chưa chấm ra. Hãy hoàn tất hoặc đổi lịch trước khi chuyển.",
    );
  await tx.employee.update({ where: { id: employeeId, leftOn: null }, data: { leftOn: today } });
  // Giữ liên kết ảnh và thiết bị cũ. Không mở lại thiết bị bị thu hồi thủ công.
  await tx.clockDevice.updateMany({
    where: { branchId, employeeId, state: { in: ["APPROVED", "PENDING"] } },
    data: { state: "MOVED" },
  });
}

export async function moveStaff(tx: Tx, branchId: string, d: Move, adminId: string) {
  const { dest } = d;
  const userId = d.op === "assign" ? d.userId : null;
  let from = [branchId];
  if (userId) {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`;
    const roles = await tx.userBranchRole.findMany({
      where: { userId, user: { active: true, deletedAt: null } },
      select: { branchId: true, role: { select: { code: true } } },
    });
    if (!roles.some((r) => r.branchId === branchId) || roles.some((r) => isAdmin(r.role.code)))
      throw forbidden("Chỉ được chuyển nhân viên thuộc chi nhánh đang làm việc.");
    // Dữ liệu cũ có thể còn nhiều cơ sở. Phải quản trị đủ tất cả nơi bị thay đổi.
    from = roles.map((r) => r.branchId).filter((id) => id !== dest);
  }
  const affected = [...from, dest].sort();
  await requireBranchAdmin(tx, adminId, affected);
  for (const id of affected) {
    await tx.$queryRaw`SELECT id FROM branches WHERE id=${id} FOR UPDATE`;
  }
  let title: string | undefined;
  if (d.op === "assign") {
    const role = await tx.role.findFirst({
      where: { branchId: dest, id: d.roleId, deletedAt: null },
    });
    if (!role || isAdmin(role.code)) throw forbidden("Chọn vai trò nhân viên tại cơ sở nhận.");
    if (
      await tx.shift.count({ where: { branchId: { in: from }, openSlot: 1, openedBy: d.userId } })
    )
      throw ruleViolation("Nhân viên đang phụ trách ca mở. Hãy kết ca trước khi chuyển.");
    title = role.name;
  }
  const now = new Date();
  const date = async (id: string) =>
    businessDay(now, "00:00", await getSetting(id, "day.timezone", tx));
  const profiles = await tx.employee.findMany({
    where: {
      branchId: { in: affected },
      userId,
      ...(d.op === "moveStaff" ? { id: d.employeeId } : {}),
    },
  });
  const source = profiles.find((p) => p.branchId === branchId);
  if (!source && d.op === "moveStaff") throw forbidden();
  if (source?.leftOn) throw ruleViolation("Hồ sơ này đã ngừng làm việc tại chi nhánh.");
  const outgoing = profiles.filter((p) => p.branchId !== dest && !p.leftOn);
  for (const staff of outgoing) await finishEmployment(tx, staff, await date(staff.branchId));
  const profile = source ?? outgoing[0];
  const existing = profiles.find((p) => p.branchId === dest);
  if (existing) {
    // Không tạo hồ sơ trùng hoặc ghi đè công, lịch và lương đã có ở nơi nhận.
    await tx.employee.update({ where: { id: existing.id }, data: { leftOn: null, title } });
  } else if (profile) {
    await tx.employee.create({
      data: {
        branchId: dest,
        userId,
        joined: await date(dest),
        name: profile.name,
        title: title ?? profile.title,
      },
    });
  }
  if (d.op === "moveStaff") return { id: d.employeeId };
  await tx.userBranchRole.deleteMany({ where: { userId: d.userId, branchId: { in: from } } });
  await tx.userBranchRole.upsert({
    where: { userId_branchId: { userId: d.userId, branchId: dest } },
    create: { userId: d.userId, branchId: dest, roleId: d.roleId },
    update: { roleId: d.roleId },
  });
  await tx.session.updateMany({
    where: { revokedAt: null, OR: [{ userId: d.userId }, { dutyCashierId: d.userId }] },
    data: { revokedAt: now },
  });
  return { id: d.userId, affected };
}
