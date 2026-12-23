import "server-only";
import { prisma } from "@/lib/db";
import { ADMIN_CODES, effectivePermissions, isAdmin, type Grants, type Scope } from "./permissions";
import type { SessionUser } from "./session";

/**
 * Người đang đăng nhập, trong vai chủ quán ở từng chi nhánh của `branchIds`, đúng thứ tự gửi vào (6H.16). Trang
 * Quản lý xem và sửa dữ liệu của các chi nhánh này, không đụng tới thu ngân, app phục vụ và bếp đang chạy. Chỉ
 * trả về nơi người đó cũng là chủ quán nên không cần nhập lại mật khẩu: không ai có thêm quyền so với trước.
 * Một câu truy vấn cho mọi nơi, để quán có cả trăm chi nhánh thì trang vẫn mở nhanh.
 */
export async function manageBranchesAs(
  user: SessionUser,
  branchIds: string[],
): Promise<SessionUser[]> {
  const others = isAdmin(user.roleCode) ? branchIds.filter((id) => id !== user.branchId) : [];
  const rows = others.length
    ? await prisma.userBranchRole.findMany({
        where: {
          userId: user.userId,
          branchId: { in: others },
          branch: { active: true, deletedAt: null },
          role: { deletedAt: null, code: { in: ADMIN_CODES } },
        },
        include: { branch: true, role: { include: { permissions: true } } },
      })
    : [];
  const at = new Map(rows.map((r) => [r.branchId, r]));
  return branchIds.flatMap((id) => {
    if (id === user.branchId) return [user];
    const row = at.get(id);
    if (!row || row.role.branchId !== id) return [];
    const grants: Grants = {};
    for (const p of effectivePermissions(row.role)) grants[p.permission] = p.scope as Scope;
    return [
      {
        ...user,
        branchId: id,
        branchCode: row.branch.code,
        branchName: row.branch.name,
        roleId: row.roleId,
        roleName: row.role.name,
        roleCode: row.role.code,
        grants,
      },
    ];
  });
}

export async function manageBranchAs(
  user: SessionUser,
  branchId: string | null | undefined,
): Promise<SessionUser | null> {
  if (!branchId) return user;
  return (await manageBranchesAs(user, [branchId]))[0] ?? null;
}
