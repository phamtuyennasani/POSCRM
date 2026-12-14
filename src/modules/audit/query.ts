import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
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

export function auditWhere(branchId: string, f: AuditFilter): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = { branchId };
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

export async function queryAudit(branchId: string, f: AuditFilter) {
  const rows = await prisma.auditLog.findMany({
    where: { ...auditWhere(branchId, f), ...(f.cursor ? { id: { lt: f.cursor } } : {}) },
    orderBy: { id: "desc" },
    take: f.limit + 1,
  });
  const more = rows.length > f.limit;
  return { rows: rows.slice(0, f.limit), nextCursor: more ? rows[f.limit - 1].id : null };
}
