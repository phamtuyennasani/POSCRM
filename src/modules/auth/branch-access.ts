import type { Tx } from "@/lib/db";
import { forbidden } from "@/lib/errors";
import "server-only";
import { ADMIN_CODES } from "./permissions";
import type { Prisma } from "@/generated/prisma/client";

// Nếu dữ liệu cũ gán một nhân viên vào nhiều nơi, chỉ cho phép vai trò quản trị
// đến khi admin chọn lại một chi nhánh. Áp dụng cho cả phiên đang mở và mã PIN.
export function workplace(branchId: string) {
  return {
    branchId,
    OR: [
      { role: { code: { in: ADMIN_CODES } } },
      { user: { branchRoles: { none: { branchId: { not: branchId } } } } },
    ],
  } satisfies Prisma.UserBranchRoleWhereInput;
}
// Kiểm tra đồng thời quyền quản trị trên mọi cơ sở bị tác động bởi một thao tác.
export async function requireBranchAdmin(
  tx: Tx,
  userId: string | null,
  branchIds: string[],
  opts: { includeOff?: boolean } = {},
) {
  const ids = [...new Set(branchIds)];
  if (!userId || !ids.length) throw forbidden();
  const rows = await tx.userBranchRole.findMany({
    where: {
      userId,
      branchId: { in: ids },
      user: { active: true, deletedAt: null },
      branch: { deletedAt: null, ...(opts.includeOff ? {} : { active: true }) },
      role: { deletedAt: null, code: { in: ADMIN_CODES } },
    },
    select: { branchId: true, role: { select: { branchId: true } } },
  });
  if (rows.length !== ids.length || rows.some((r) => r.role.branchId !== r.branchId))
    throw forbidden("Cần quyền quản trị tại tất cả chi nhánh liên quan.");
}
