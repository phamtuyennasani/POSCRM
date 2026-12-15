import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { milliToDecimalString, toMilli } from "@/lib/quantity";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";

// Danh mục lý do hủy (1A.4.16), lý do giảm giá (1B.2.2) và món tự thêm khi mở đơn (1A.4.8).

export const cancelReasonSchema = z.object({
  kind: z.enum(["ITEM", "ORDER", "DISCOUNT"]),
  text: z.string().trim().min(1, "Chưa nhập lý do").max(150),
  active: z.boolean().default(true),
});

export async function listCancelReasons(branchId: string, onlyActive = false) {
  return prisma.cancelReason.findMany({
    where: { branchId, ...(onlyActive ? { active: true } : {}) },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }],
    select: { id: true, kind: true, text: true, active: true, sortOrder: true },
  });
}

export async function saveCancelReason(
  actor: AuditActor,
  id: string | null,
  raw: z.input<typeof cancelReasonSchema>,
) {
  const input = cancelReasonSchema.parse(raw);
  return transaction(async (tx) => {
    const before = id
      ? await tx.cancelReason.findFirst({ where: { id, branchId: actor.branchId } })
      : null;
    if (id && !before) throw notFound("Không tìm thấy lý do");
    const sortOrder =
      before?.sortOrder ??
      ((
        await tx.cancelReason.aggregate({
          where: { branchId: actor.branchId },
          _max: { sortOrder: true },
        })
      )._max.sortOrder ?? 0) + 1;
    const row = id
      ? await tx.cancelReason.update({ where: { id }, data: input })
      : await tx.cancelReason.create({ data: { ...input, branchId: actor.branchId, sortOrder } });
    await writeAudit(tx, actor, {
      action: "cancel_reason.save",
      entityType: "cancel_reason",
      entityId: row.id,
      entityLabel: row.text,
      before: before ? { ly_do: before.text, dang_dung: before.active } : null,
      after: { ly_do: row.text, dang_dung: row.active },
    });
    return row;
  });
}

export const defaultItemsSchema = z
  .array(
    z.object({
      productId: z.string().length(26),
      variantId: z.string().length(26).nullable().optional(),
      quantity: z.union([z.number(), z.string()]).default(1),
      perGuest: z.boolean().default(false),
      orderTypes: z
        .array(z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]))
        .min(1, "Chọn ít nhất một loại đơn"),
      active: z.boolean().default(true),
    }),
  )
  .max(20);

export async function listDefaultItems(branchId: string) {
  const rows = await prisma.defaultOrderItem.findMany({
    where: { branchId },
    orderBy: { createdAt: "asc" },
  });
  const products = await prisma.product.findMany({
    where: { id: { in: rows.map((r) => r.productId) } },
    select: { id: true, name: true },
  });
  return rows.map((r) => ({
    id: r.id,
    productId: r.productId,
    productName: products.find((p) => p.id === r.productId)?.name ?? "(món đã xóa)",
    variantId: r.variantId,
    quantity: Number(r.quantity),
    perGuest: r.perGuest,
    orderTypes: r.orderTypes as string[],
    active: r.active,
  }));
}

/** Lưu cả danh sách món tự thêm (thay thế danh sách cũ). */
export async function saveDefaultItems(actor: AuditActor, raw: z.input<typeof defaultItemsSchema>) {
  const items = defaultItemsSchema.parse(raw);
  return transaction(async (tx) => {
    const products = await tx.product.findMany({
      where: {
        id: { in: items.map((i) => i.productId) },
        branchId: actor.branchId,
        deletedAt: null,
      },
    });
    if (products.length !== new Set(items.map((i) => i.productId)).size)
      throw badRequest("Có món không còn trong thực đơn");
    const before = await tx.defaultOrderItem.findMany({ where: { branchId: actor.branchId } });
    await tx.defaultOrderItem.deleteMany({ where: { branchId: actor.branchId } });
    for (const i of items) {
      const q = toMilli(i.quantity);
      if (q <= 0) throw badRequest("Số lượng phải lớn hơn 0");
      await tx.defaultOrderItem.create({
        data: {
          branchId: actor.branchId,
          productId: i.productId,
          variantId: i.variantId ?? null,
          quantity: milliToDecimalString(q),
          perGuest: i.perGuest,
          orderTypes: i.orderTypes,
          active: i.active,
        },
      });
    }
    const name = (id: string) => products.find((p) => p.id === id)?.name ?? id;
    await writeAudit(tx, actor, {
      action: "default_item.save",
      entityType: "default_item",
      before: { mon: before.map((b) => name(b.productId)).join(", ") },
      after: {
        mon: items
          .map((i) => `${name(i.productId)}${i.perGuest ? " (theo số khách)" : ""}`)
          .join(", "),
      },
    });
    return { count: items.length };
  });
}
