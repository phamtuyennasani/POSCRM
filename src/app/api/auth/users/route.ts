import { prisma } from "@/lib/db";
import { publicApi } from "@/server/api";
import { defaultBranch } from "@/modules/auth/login";

// Danh sách người dùng cho màn chọn tên rồi nhập PIN (không cần đăng nhập, chỉ trong wifi quán).
export const GET = publicApi(async () => {
  const branch = await defaultBranch();
  const rows = await prisma.userBranchRole.findMany({
    where: { branchId: branch.id, user: { active: true, deletedAt: null } },
    include: { user: true, role: true },
  });
  const order = ["CASHIER", "MANAGER", "WAITER", "KITCHEN", "OWNER"];
  rows.sort(
    (a, b) =>
      (order.indexOf(a.role.code ?? "") + 1 || 9) - (order.indexOf(b.role.code ?? "") + 1 || 9) ||
      a.user.displayName.localeCompare(b.user.displayName, "vi"),
  );
  const now = new Date();
  return {
    branch: { id: branch.id, name: branch.name },
    users: rows.map((r) => ({
      id: r.userId,
      name: r.user.displayName,
      roleName: r.role.name,
      roleCode: r.role.code,
      loginMethod: r.user.loginMethod,
      locked: !!(r.user.lockedUntil && r.user.lockedUntil > now),
    })),
  };
});
