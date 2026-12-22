import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, conflict, notFound, ruleViolation } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import {
  effectivePermissions,
  roleAllowsPermission,
  PERMISSIONS,
  SCOPE_LABEL,
  type Scope,
} from "@/modules/auth/permissions";

// Vai trò và quyền (0.3.9, 1B.6.1 sao chép vai trò). Đổi quyền ghi nhật ký trước và sau (0.4.2).

export async function listRoles(branchId: string) {
  const roles = await prisma.role.findMany({
    where: { branchId, deletedAt: null },
    include: {
      permissions: true,
      _count: { select: { userRoles: { where: { user: { deletedAt: null } } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    isSystem: r.isSystem,
    userCount: r._count.userRoles,
    grants: Object.fromEntries(
      effectivePermissions(r).map((p) => [p.permission, p.scope]),
    ) as Record<string, Scope>,
  }));
}

export const roleNameSchema = z.string().trim().min(1, "Chưa nhập tên vai trò").max(100);

export async function createRole(actor: AuditActor, name: string, copyFromId?: string | null) {
  name = roleNameSchema.parse(name);
  if (await prisma.role.findFirst({ where: { branchId: actor.branchId, name, deletedAt: null } })) {
    throw conflict(`Đã có vai trò "${name}"`);
  }
  const source = copyFromId
    ? await prisma.role.findFirst({
        where: { id: copyFromId, branchId: actor.branchId },
        include: { permissions: true },
      })
    : null;
  if (copyFromId && !source) throw notFound("Không tìm thấy vai trò để sao chép");
  // Bản sao không vào được ứng dụng Phục vụ mà lại mở màn thu ngân (quyết định 121).
  if (source?.code === "WAITER")
    throw ruleViolation("Mỗi chi nhánh dùng một vai trò Phục vụ, không sao chép vai trò này");
  const copied = source
    ? effectivePermissions(source).filter((p) => roleAllowsPermission(null, p.permission))
    : [];
  return transaction(async (tx) => {
    const role = await tx.role.create({ data: { branchId: actor.branchId, name } });
    if (copied.length) {
      await tx.rolePermission.createMany({
        data: copied.map((p) => ({
          roleId: role.id,
          permission: p.permission,
          scope: p.scope,
        })),
      });
    }
    await writeAudit(tx, actor, {
      action: source ? "role.copy" : "role.create",
      entityType: "role",
      entityId: role.id,
      entityLabel: `Vai trò ${name}`,
      after: source ? { sao_chep_tu: source.name, so_quyen: copied.length } : { so_quyen: 0 },
    });
    return role;
  });
}

export async function renameRole(actor: AuditActor, id: string, name: string) {
  name = roleNameSchema.parse(name);
  const role = await prisma.role.findFirst({
    where: { id, branchId: actor.branchId, deletedAt: null },
  });
  if (!role) throw notFound("Không tìm thấy vai trò");
  await prisma.role.update({ where: { id }, data: { name } });
  await writeAudit(prisma, actor, {
    action: "role.rename",
    entityType: "role",
    entityId: id,
    entityLabel: `Vai trò ${name}`,
    before: { ten: role.name },
    after: { ten: name },
  });
}

export async function deleteRole(actor: AuditActor, id: string) {
  const role = await prisma.role.findFirst({
    where: { id, branchId: actor.branchId, deletedAt: null },
    include: { _count: { select: { userRoles: true } } },
  });
  if (!role) throw notFound("Không tìm thấy vai trò");
  if (role.isSystem) throw ruleViolation("Không xóa được vai trò Chủ quán");
  if (role._count.userRoles > 0)
    throw ruleViolation("Vai trò còn người dùng, đổi vai trò cho họ trước");
  await prisma.role.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(prisma, actor, {
    action: "role.delete",
    entityType: "role",
    entityId: id,
    entityLabel: `Vai trò ${role.name}`,
  });
}

export const permissionMatrixSchema = z.record(
  z.string().length(26),
  z.record(z.string(), z.enum(["ALL", "OWN", "APPROVAL"]).nullable()),
);

function describe(code: string, scope: Scope | null | undefined) {
  if (!scope) return "Không";
  return scope === "ALL" ? "Có" : SCOPE_LABEL[scope];
}

/** Lưu bảng quyền nhiều vai trò một lần. Vai trò Chủ quán luôn đủ quyền, không sửa được. */
export async function savePermissionMatrix(
  actor: AuditActor,
  matrix: z.infer<typeof permissionMatrixSchema>,
) {
  const roles = await prisma.role.findMany({
    where: { id: { in: Object.keys(matrix) }, branchId: actor.branchId, deletedAt: null },
    include: { permissions: true },
  });
  const defs = new Map(PERMISSIONS.map((p) => [p.code, p]));
  return transaction(async (tx) => {
    let changed = 0;
    for (const role of roles) {
      if (role.isSystem) continue;
      const desired = matrix[role.id];
      const current = new Map(role.permissions.map((p) => [p.permission, p.scope as Scope]));
      for (const [code, scope] of Object.entries(desired)) {
        const def = defs.get(code);
        if (!def) throw badRequest(`Quyền "${code}" không tồn tại`);
        if (!roleAllowsPermission(role.code, code)) {
          if (scope) throw badRequest("Quyền này không áp dụng cho vai trò đã chọn");
          continue;
        }
        if (scope && scope !== "ALL" && !def.scopes.includes(scope)) {
          throw badRequest(`Quyền "${def.label}" không có lựa chọn "${SCOPE_LABEL[scope]}"`);
        }
        const before = current.get(code) ?? null;
        if (before === scope) continue;
        if (scope) {
          await tx.rolePermission.upsert({
            where: { roleId_permission: { roleId: role.id, permission: code } },
            create: { roleId: role.id, permission: code, scope },
            update: { scope },
          });
        } else {
          await tx.rolePermission.deleteMany({ where: { roleId: role.id, permission: code } });
        }
        changed += 1;
        await writeAudit(tx, actor, {
          action: "role.permissions",
          entityType: "role",
          entityId: role.id,
          entityLabel: `${role.name} · ${def.label}`,
          before: describe(code, before),
          after: describe(code, scope),
        });
      }
    }
    return { changed };
  });
}
