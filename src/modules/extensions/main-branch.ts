import "server-only";
import { prisma, type Tx } from "@/lib/db";

// Chi nhánh chính (KE-HOACH quyết định 151): trang Quản lý mở ra là chi nhánh này. Lúc nào cũng có đúng một, nên
// chỉ lưu nơi chủ quán đã tích; chưa tích, hoặc quán chỉ có một chi nhánh, thì là chi nhánh mở sớm nhất.

const KEY = "branch.main";
const live = { active: true, deletedAt: null };

export async function mainBranchId(db: Tx | typeof prisma = prisma): Promise<string | null> {
  const picked = await db.setting.findFirst({
    where: { key: KEY, branch: live },
    orderBy: { updatedAt: "desc" },
    select: { branchId: true },
  });
  if (picked) return picked.branchId;
  const oldest = await db.branch.findFirst({
    where: live,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return oldest?.id ?? null;
}

/** Đổi chi nhánh chính. Khóa bảng chi nhánh để hai người cùng đổi thì vẫn chỉ còn một nơi được tích. */
export async function setMainBranch(tx: Tx, branchId: string, userId: string) {
  await tx.$queryRaw`SELECT id FROM branches WHERE deleted_at IS NULL FOR UPDATE`;
  await tx.setting.deleteMany({ where: { key: KEY } });
  await tx.setting.create({ data: { branchId, key: KEY, value: true, updatedBy: userId } });
}
