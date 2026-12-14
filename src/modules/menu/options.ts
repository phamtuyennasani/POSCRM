import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";

// Topping, nhóm lựa chọn (1A.1.6) và ghi chú mẫu (1A.1.7).

const id = z.string().length(26);
const money = z.number().int().min(0).max(100_000_000);

export const modifierGroupSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên nhóm").max(100),
  minSelect: z.number().int().min(0).max(20).default(0),
  maxSelect: z.number().int().min(0).max(20).default(0),
  allowQuantity: z.boolean().default(false),
  active: z.boolean().default(true),
  modifiers: z
    .array(
      z.object({
        id: id.optional(),
        name: z.string().trim().min(1, "Chưa nhập tên lựa chọn").max(100),
        price: money.default(0),
        active: z.boolean().default(true),
      }),
    )
    .min(1, "Nhóm phải có ít nhất một lựa chọn")
    .max(50),
  // Gắn cho nhóm món (món trong nhóm và nhóm con đều có)
  categoryIds: z.array(id).max(50).default([]),
});

export async function listModifierGroups(branchId: string) {
  const groups = await prisma.modifierGroup.findMany({
    where: { branchId, deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      modifiers: { where: { deletedAt: null }, orderBy: { sortOrder: "asc" } },
      links: {
        include: {
          product: { select: { id: true, name: true, deletedAt: true } },
          category: { select: { id: true, name: true } },
        },
      },
    },
  });
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    minSelect: g.minSelect,
    maxSelect: g.maxSelect,
    allowQuantity: g.allowQuantity,
    active: g.active,
    modifiers: g.modifiers.map((m) => ({
      id: m.id,
      name: m.name,
      price: m.price,
      active: m.active,
    })),
    categoryIds: g.links.filter((l) => l.categoryId).map((l) => l.categoryId!),
    categoryNames: g.links.filter((l) => l.category).map((l) => l.category!.name),
    products: g.links
      .filter((l) => l.product && !l.product.deletedAt)
      .map((l) => ({ id: l.product!.id, name: l.product!.name })),
  }));
}

export async function saveModifierGroup(
  actor: AuditActor,
  groupId: string | null,
  input: z.infer<typeof modifierGroupSchema>,
) {
  if (input.maxSelect > 0 && input.minSelect > input.maxSelect) {
    throw badRequest("Số lựa chọn tối thiểu lớn hơn tối đa");
  }
  return transaction(async (tx) => {
    let g;
    if (groupId) {
      const before = await tx.modifierGroup.findFirst({
        where: { id: groupId, branchId: actor.branchId, deletedAt: null },
      });
      if (!before) throw notFound("Không tìm thấy nhóm lựa chọn");
      g = await tx.modifierGroup.update({
        where: { id: groupId },
        data: {
          name: input.name,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          allowQuantity: input.allowQuantity,
          active: input.active,
        },
      });
    } else {
      g = await tx.modifierGroup.create({
        data: {
          branchId: actor.branchId,
          name: input.name,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          allowQuantity: input.allowQuantity,
          active: input.active,
        },
      });
    }
    const keep: string[] = [];
    for (const [i, m] of input.modifiers.entries()) {
      if (m.id) {
        const r = await tx.modifier.updateMany({
          where: { id: m.id, groupId: g.id },
          data: { name: m.name, price: m.price, active: m.active, sortOrder: i },
        });
        if (r.count) {
          keep.push(m.id);
          continue;
        }
      }
      const c = await tx.modifier.create({
        data: { groupId: g.id, name: m.name, price: m.price, active: m.active, sortOrder: i },
      });
      keep.push(c.id);
    }
    await tx.modifier.updateMany({
      where: { groupId: g.id, deletedAt: null, id: { notIn: keep } },
      data: { deletedAt: new Date() },
    });
    await tx.productModifierGroup.deleteMany({
      where: { groupId: g.id, categoryId: { not: null } },
    });
    if (input.categoryIds.length) {
      await tx.productModifierGroup.createMany({
        data: input.categoryIds.map((categoryId) => ({ groupId: g.id, categoryId })),
      });
    }
    await writeAudit(tx, actor, {
      action: "modifier_group.save",
      entityType: "modifier_group",
      entityId: g.id,
      entityLabel: `Nhóm lựa chọn ${g.name}`,
      after: {
        ten: g.name,
        lua_chon: input.modifiers
          .map((m) => `${m.name}${m.price ? ` +${m.price}` : ""}`)
          .join(", "),
      },
    });
    return g;
  });
}

export async function deleteModifierGroup(actor: AuditActor, groupId: string) {
  const g = await prisma.modifierGroup.findFirst({
    where: { id: groupId, branchId: actor.branchId, deletedAt: null },
  });
  if (!g) throw notFound("Không tìm thấy nhóm lựa chọn");
  await transaction(async (tx) => {
    await tx.modifierGroup.update({
      where: { id: groupId },
      data: { deletedAt: new Date(), active: false },
    });
    await tx.productModifierGroup.deleteMany({ where: { groupId } });
    await writeAudit(tx, actor, {
      action: "modifier_group.delete",
      entityType: "modifier_group",
      entityId: groupId,
      entityLabel: `Nhóm lựa chọn ${g.name}`,
    });
  });
}

export const noteGroupSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên nhóm ghi chú").max(100),
  allProducts: z.boolean().default(false),
  active: z.boolean().default(true),
  notes: z
    .array(z.string().trim().min(1).max(100))
    .min(1, "Nhóm phải có ít nhất một ghi chú")
    .max(50),
  categoryIds: z.array(id).max(50).default([]),
});

export async function listNoteGroups(branchId: string) {
  const groups = await prisma.noteGroup.findMany({
    where: { branchId, deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      notes: { orderBy: { sortOrder: "asc" } },
      links: {
        include: {
          category: { select: { id: true, name: true } },
          product: { select: { id: true, name: true } },
        },
      },
    },
  });
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    allProducts: g.allProducts,
    active: g.active,
    notes: g.notes.map((n) => n.text),
    categoryIds: g.links.filter((l) => l.categoryId).map((l) => l.categoryId!),
    categoryNames: g.links.filter((l) => l.category).map((l) => l.category!.name),
    productNames: g.links.filter((l) => l.product).map((l) => l.product!.name),
  }));
}

export async function saveNoteGroup(
  actor: AuditActor,
  groupId: string | null,
  input: z.infer<typeof noteGroupSchema>,
) {
  return transaction(async (tx) => {
    let g;
    if (groupId) {
      const before = await tx.noteGroup.findFirst({
        where: { id: groupId, branchId: actor.branchId, deletedAt: null },
      });
      if (!before) throw notFound("Không tìm thấy nhóm ghi chú");
      g = await tx.noteGroup.update({
        where: { id: groupId },
        data: { name: input.name, allProducts: input.allProducts, active: input.active },
      });
    } else {
      g = await tx.noteGroup.create({
        data: {
          branchId: actor.branchId,
          name: input.name,
          allProducts: input.allProducts,
          active: input.active,
        },
      });
    }
    await tx.noteTemplate.deleteMany({ where: { groupId: g.id } });
    await tx.noteTemplate.createMany({
      data: [...new Set(input.notes)].map((text, i) => ({ groupId: g.id, text, sortOrder: i })),
    });
    await tx.noteGroupLink.deleteMany({ where: { groupId: g.id, categoryId: { not: null } } });
    if (!input.allProducts && input.categoryIds.length) {
      await tx.noteGroupLink.createMany({
        data: input.categoryIds.map((categoryId) => ({ groupId: g.id, categoryId })),
      });
    }
    await writeAudit(tx, actor, {
      action: "note_group.save",
      entityType: "note_group",
      entityId: g.id,
      entityLabel: `Ghi chú mẫu ${g.name}`,
      after: { ten: g.name, ghi_chu: input.notes.join(", ") },
    });
    return g;
  });
}

export async function deleteNoteGroup(actor: AuditActor, groupId: string) {
  const g = await prisma.noteGroup.findFirst({
    where: { id: groupId, branchId: actor.branchId, deletedAt: null },
  });
  if (!g) throw notFound("Không tìm thấy nhóm ghi chú");
  await transaction(async (tx) => {
    await tx.noteGroup.update({
      where: { id: groupId },
      data: { deletedAt: new Date(), active: false },
    });
    await tx.noteGroupLink.deleteMany({ where: { groupId } });
    await writeAudit(tx, actor, {
      action: "note_group.delete",
      entityType: "note_group",
      entityId: groupId,
      entityLabel: `Ghi chú mẫu ${g.name}`,
    });
  });
}
