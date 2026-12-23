import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { writeAudit, type AuditActor } from "./audit";
import { ACTION_CATEGORIES } from "./labels";

export const auditFilterSchema = z.object({
  from: z.string().optional(), // ISO
  to: z.string().optional(),
  userId: z.string().optional(),
  category: z.string().optional(),
  sensitive: z.coerce.boolean().optional(),
  q: z.string().max(100).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(100),
});

export type AuditFilter = z.infer<typeof auditFilterSchema>;

/** `branchId` là một chi nhánh, hoặc danh sách chi nhánh khi trang Quản lý xem gộp. */
export function auditWhere(branchId: string | string[], f: AuditFilter): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {
    branchId: typeof branchId === "string" ? branchId : { in: branchId },
  };
  const and: Prisma.AuditLogWhereInput[] = [];
  if (f.from || f.to)
    where.createdAt = {
      ...(f.from ? { gte: new Date(f.from) } : {}),
      ...(f.to ? { lt: new Date(f.to) } : {}),
    };
  if (f.userId) where.userId = f.userId;
  if (f.sensitive) where.sensitive = true;
  if (f.category) {
    const cat = ACTION_CATEGORIES.find((c) => c.value === f.category);
    if (cat) and.push({ OR: cat.prefixes.map((p) => ({ action: { startsWith: p } })) });
  }
  if (f.q) {
    and.push({
      OR: [
        { entityLabel: { contains: f.q } },
        { entityId: { contains: f.q } },
        { reason: { contains: f.q } },
        { userName: { contains: f.q } },
      ],
    });
  }
  if (and.length) where.AND = and;
  return where;
}

/** Mới nhất trước. Mã dòng tăng theo thời gian nên lật trang bằng mã vẫn đúng khi gộp nhiều chi nhánh. */
export async function queryAudit(branchId: string | string[], f: AuditFilter) {
  const rows = await prisma.auditLog.findMany({
    where: { ...auditWhere(branchId, f), ...(f.cursor ? { id: { lt: f.cursor } } : {}) },
    orderBy: { id: "desc" },
    take: f.limit + 1,
  });
  const more = rows.length > f.limit;
  return { rows: rows.slice(0, f.limit), nextCursor: more ? rows[f.limit - 1].id : null };
}

/**
 * Ghi nhật ký một lần xuất file. File gộp nhiều chi nhánh thì ghi vào nhật ký của từng nơi trong file, để xem
 * nhật ký riêng nơi nào cũng thấy dữ liệu của nơi đó đã được xuất.
 */
export async function exported(
  actor: AuditActor,
  branches: { branchId: string }[],
  entityType: string,
  label: (branchId: string) => string,
) {
  for (const { branchId } of branches)
    await writeAudit(
      prisma,
      { ...actor, branchId },
      {
        action: "data.export",
        entityType,
        entityLabel: label(branchId),
      },
    );
}
