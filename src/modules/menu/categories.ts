import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";

// Nhóm món nhiều cấp (1A.1.2): thêm, sửa, sắp xếp, ngừng dùng. Không xóa cứng.

const id = z.string().length(26);

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên nhóm").max(100),
  parentId: id.nullable().optional(),
  stationId: id.nullable().optional(),
  active: z.boolean().default(true),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export async function listCategories(branchId: string) {
  const [rows, counts] = await Promise.all([
    prisma.category.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { station: { select: { id: true, name: true } } },
    }),
    prisma.product.groupBy({
      by: ["categoryId"],
      where: { branchId, deletedAt: null },
      _count: { _all: true },
    }),
  ]);
  const countMap = new Map(counts.map((c) => [c.categoryId, c._count._all]));
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    parentId: c.parentId,
    stationId: c.stationId,
    stationName: c.station?.name ?? null,
    sortOrder: c.sortOrder,
    active: c.active,
    productCount: countMap.get(c.id) ?? 0,
  }));
}

async function checkParent(
  branchId: string,
  selfId: string | null,
  parentId: string | null | undefined,
) {
  if (!parentId) return;
  const all = await prisma.category.findMany({
    where: { branchId, deletedAt: null },
    select: { id: true, parentId: true },
  });
  const byId = new Map(all.map((c) => [c.id, c]));
  if (!byId.has(parentId)) throw badRequest("Không tìm thấy nhóm cha");
  // Chặn vòng lặp: nhóm cha không được là chính nó hoặc nhóm con của nó.
  let cur: string | null = parentId;
  while (cur) {
    if (cur === selfId) throw badRequest("Không chọn được nhóm con làm nhóm cha");
    cur = byId.get(cur)?.parentId ?? null;
  }
}

async function checkStation(branchId: string, stationId: string | null | undefined) {
  if (!stationId) return;
  const s = await prisma.station.findFirst({ where: { id: stationId, branchId, deletedAt: null } });
  if (!s) throw badRequest("Không tìm thấy khu chế biến");
}

export async function createCategory(actor: AuditActor, input: CategoryInput) {
  await checkParent(actor.branchId, null, input.parentId);
  await checkStation(actor.branchId, input.stationId);
  const last = await prisma.category.aggregate({
    where: { branchId: actor.branchId, parentId: input.parentId ?? null },
    _max: { sortOrder: true },
  });
  return transaction(async (tx) => {
    const c = await tx.category.create({
      data: {
        branchId: actor.branchId,
        name: input.name,
        parentId: input.parentId ?? null,
        stationId: input.stationId ?? null,
        active: input.active,
        sortOrder: (last._max.sortOrder ?? 0) + 1,
      },
    });
    await writeAudit(tx, actor, {
      action: "category.create",
      entityType: "category",
      entityId: c.id,
      entityLabel: `Nhóm món ${c.name}`,
      after: { ten: c.name },
    });
    return c;
  });
}

export async function updateCategory(actor: AuditActor, categoryId: string, input: CategoryInput) {
  const before = await prisma.category.findFirst({
    where: { id: categoryId, branchId: actor.branchId, deletedAt: null },
  });
  if (!before) throw notFound("Không tìm thấy nhóm món");
  await checkParent(actor.branchId, categoryId, input.parentId);
  await checkStation(actor.branchId, input.stationId);
  return transaction(async (tx) => {
    const c = await tx.category.update({
      where: { id: categoryId },
      data: {
        name: input.name,
        parentId: input.parentId ?? null,
        stationId: input.stationId ?? null,
        active: input.active,
      },
    });
    await writeAudit(tx, actor, {
      action: "category.update",
      entityType: "category",
      entityId: c.id,
      entityLabel: `Nhóm món ${c.name}`,
      before: { ten: before.name, dang_dung: before.active },
      after: { ten: c.name, dang_dung: c.active },
    });
    return c;
  });
}

/** Sắp xếp lại thứ tự hiện ở thu ngân theo danh sách mã truyền vào. */
export async function reorderCategories(actor: AuditActor, ids: string[]) {
  await transaction(async (tx) => {
    for (const [i, cid] of ids.entries()) {
      await tx.category.updateMany({
        where: { id: cid, branchId: actor.branchId },
        data: { sortOrder: i + 1 },
      });
    }
  });
}

/** Tìm hoặc tạo nhóm theo tên (dùng khi nhập Excel). */
export async function ensureCategoryPath(
  tx: Parameters<Parameters<typeof transaction>[0]>[0],
  branchId: string,
  name: string,
  parentName: string | null,
): Promise<string> {
  let parentId: string | null = null;
  if (parentName) {
    const parent: { id: string } | null = await tx.category.findFirst({
      where: { branchId, name: parentName, parentId: null, deletedAt: null },
    });
    parentId =
      parent?.id ?? (await tx.category.create({ data: { branchId, name: parentName } })).id;
  }
  const existing = await tx.category.findFirst({
    where: { branchId, name, parentId, deletedAt: null },
  });
  if (existing) return existing.id;
  return (await tx.category.create({ data: { branchId, name, parentId } })).id;
}
