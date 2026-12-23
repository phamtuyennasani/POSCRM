import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { businessDay, businessDayRange } from "@/lib/business-day";
import { formatMoney } from "@/lib/format";
import { searchKey } from "@/lib/text";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { createSoldOutNotice, publishNotices } from "@/modules/notifications/notifications";
import { nextSequence } from "@/modules/sequences/sequences";
import { getSettings } from "@/modules/settings/settings";
import { TAX_RATE_CODES, TAX_RATE_LABELS } from "./labels";
import { SOLD_OUT_MANUAL_UNTIL } from "./sold-out";

// Món (1A.1.3 đến 1A.1.11, 1A.1.15): món thường, theo cân, có cỡ, topping, ghi chú mẫu, combo.

const id = z.string().length(26);
const money = z.number().int("Giá phải là số đồng nguyên").min(0).max(1_000_000_000);
const qty = z.number().positive().max(9999);

export const variantSchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1, "Chưa nhập tên cỡ").max(50),
  code: z.string().trim().max(30).optional().nullable(),
  price: money,
  active: z.boolean().default(true),
});

export const comboSchema = z.object({
  items: z
    .array(
      z.object({ productId: id, variantId: id.nullable().optional(), quantity: qty.default(1) }),
    )
    .default([]),
  groups: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Chưa nhập tên nhóm combo").max(100),
        minSelect: z.number().int().min(0).max(50),
        maxSelect: z.number().int().min(1).max(50),
        items: z
          .array(
            z.object({
              productId: id,
              variantId: id.nullable().optional(),
              extraPrice: money.default(0),
            }),
          )
          .min(1, "Nhóm combo phải có ít nhất một món"),
      }),
    )
    .default([]),
});
export type ComboInput = z.infer<typeof comboSchema>;

export const productInputSchema = z.object({
  code: z.string().trim().max(30).optional().nullable(),
  name: z.string().trim().min(1, "Chưa nhập tên món").max(150),
  categoryId: id,
  kind: z.enum(["NORMAL", "COMBO"]).default("NORMAL"),
  unit: z.string().trim().min(1).max(20).default("phần"),
  price: money,
  byWeight: z.boolean().default(false),
  taxRate: z.enum(TAX_RATE_CODES).default("DEFAULT"),
  alcoholTobacco: z.boolean().default(false),
  stationId: id.nullable().optional(),
  description: z.string().max(2000).optional().nullable(),
  barcode: z.string().trim().max(50).optional().nullable(),
  active: z.boolean().default(true),
  variants: z.array(variantSchema).max(20).default([]),
  modifierGroupIds: z.array(id).max(30).default([]),
  noteGroupIds: z.array(id).max(30).default([]),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  // Ảnh dạng data URL đã thu nhỏ ở trình duyệt; undefined là giữ nguyên, null là bỏ ảnh.
  image: z.string().max(400_000).nullable().optional(),
  combo: comboSchema.optional(),
});
export type ProductInput = z.input<typeof productInputSchema>;

export const productFilterSchema = z.object({
  q: z.string().max(100).optional(),
  categoryId: id.optional(),
  status: z.enum(["all", "selling", "stopped", "soldout"]).default("all"),
});

function stationOf(
  p: { stationId: string | null; categoryId: string },
  categories: Map<string, { stationId: string | null; parentId: string | null }>,
): string | null {
  if (p.stationId) return p.stationId;
  let cur: string | null = p.categoryId;
  while (cur) {
    const c = categories.get(cur);
    if (!c) break;
    if (c.stationId) return c.stationId;
    cur = c.parentId;
  }
  return null;
}

export async function listProducts(branchId: string, filter: z.infer<typeof productFilterSchema>) {
  const now = new Date();
  const [products, categories, stations] = await Promise.all([
    prisma.product.findMany({
      where: {
        branchId,
        deletedAt: null,
        kind: { in: ["NORMAL", "COMBO"] },
        ...(filter.status === "selling" ? { active: true } : {}),
        ...(filter.status === "stopped" ? { active: false } : {}),
        ...(filter.status === "soldout" ? { soldOutUntil: { gt: now } } : {}),
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { variants: { where: { deletedAt: null } } } } },
    }),
    prisma.category.findMany({ where: { branchId, deletedAt: null } }),
    prisma.station.findMany({ where: { branchId, deletedAt: null } }),
  ]);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const stationNames = new Map(stations.map((s) => [s.id, s.name]));
  // Lọc theo nhóm: gồm cả các nhóm con.
  let allowed: Set<string> | null = null;
  if (filter.categoryId) {
    allowed = new Set([filter.categoryId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of categories) {
        if (c.parentId && allowed.has(c.parentId) && !allowed.has(c.id)) {
          allowed.add(c.id);
          grew = true;
        }
      }
    }
  }
  const q = filter.q ? searchKey(filter.q) : "";
  return products
    .filter((p) => !allowed || allowed.has(p.categoryId))
    .filter(
      (p) =>
        !q ||
        q.split(" ").every((w) => searchKey(`${p.name} ${p.code} ${p.barcode ?? ""}`).includes(w)),
    )
    .map((p) => {
      const stationId = stationOf(p, catMap);
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        kind: p.kind,
        unit: p.unit,
        price: p.price,
        byWeight: p.byWeight,
        taxRate: p.taxRate,
        categoryId: p.categoryId,
        categoryName: catMap.get(p.categoryId)?.name ?? "",
        stationId,
        stationName: stationId ? (stationNames.get(stationId) ?? null) : null,
        active: p.active,
        soldOut: !!p.soldOutUntil && p.soldOutUntil > now,
        variantCount: p._count.variants,
      };
    });
}

/** Món của nhiều chi nhánh cho trang Món xem gộp: từng nơi vẫn đọc như cũ, mỗi dòng ghi thêm chi nhánh. */
export async function listProductsOf(
  branchIds: string[],
  filter: z.infer<typeof productFilterSchema>,
) {
  const lists = await Promise.all(branchIds.map((branchId) => listProducts(branchId, filter)));
  return lists.flatMap((rows, i) => rows.map((r) => ({ ...r, branchId: branchIds[i] })));
}

export async function getProduct(branchId: string, productId: string) {
  const p = await prisma.product.findFirst({
    where: { id: productId, branchId, deletedAt: null },
    include: {
      variants: { where: { deletedAt: null }, orderBy: { sortOrder: "asc" } },
      modifierLinks: { orderBy: { sortOrder: "asc" } },
      noteLinks: true,
      tags: true,
      images: { orderBy: { sortOrder: "asc" }, take: 1 },
      comboItems: { orderBy: { sortOrder: "asc" } },
      comboGroups: {
        orderBy: { sortOrder: "asc" },
        include: { items: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
  if (!p) throw notFound("Không tìm thấy món");
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    categoryId: p.categoryId,
    kind: p.kind as "NORMAL" | "COMBO",
    unit: p.unit,
    price: p.price,
    byWeight: p.byWeight,
    taxRate: p.taxRate,
    alcoholTobacco: p.alcoholTobacco,
    stationId: p.stationId,
    description: p.description,
    barcode: p.barcode,
    active: p.active,
    soldOut: !!p.soldOutUntil && p.soldOutUntil > new Date(),
    variants: p.variants.map((v) => ({
      id: v.id,
      name: v.name,
      code: v.code,
      price: v.price,
      active: v.active,
    })),
    modifierGroupIds: p.modifierLinks.map((l) => l.groupId),
    noteGroupIds: p.noteLinks.map((l) => l.groupId),
    tags: p.tags.map((t) => t.tag),
    image: p.images[0]?.data ?? null,
    combo: {
      items: p.comboItems.map((c) => ({
        productId: c.productId,
        variantId: c.variantId,
        quantity: Number(c.quantity),
      })),
      groups: p.comboGroups.map((g) => ({
        name: g.name,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        items: g.items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          extraPrice: i.extraPrice,
        })),
      })),
    },
  };
}

async function newProductCode(tx: Tx, branchId: string): Promise<string> {
  for (;;) {
    const n = await nextSequence(branchId, "product", "", tx);
    const code = `M${String(n).padStart(3, "0")}`;
    const taken = await tx.product.findFirst({ where: { branchId, code } });
    if (!taken) return code;
  }
}

async function validateCombo(tx: Tx, branchId: string, selfId: string | null, combo: ComboInput) {
  if (combo.items.length === 0 && combo.groups.length === 0) {
    throw badRequest("Combo phải có món thành phần hoặc nhóm món tự chọn");
  }
  for (const g of combo.groups) {
    if (g.minSelect > g.maxSelect)
      throw badRequest(`Nhóm "${g.name}": số món tối thiểu lớn hơn tối đa`);
    if (g.items.length < g.minSelect)
      throw badRequest(`Nhóm "${g.name}": số món để chọn ít hơn số món tối thiểu`);
  }
  const ids = [
    ...combo.items.map((i) => i.productId),
    ...combo.groups.flatMap((g) => g.items.map((i) => i.productId)),
  ];
  const parts = await tx.product.findMany({
    where: { id: { in: ids }, branchId, deletedAt: null },
    select: { id: true, kind: true, name: true, byWeight: true },
  });
  const byId = new Map(parts.map((p) => [p.id, p]));
  for (const pid of ids) {
    const p = byId.get(pid);
    if (!p) throw badRequest("Món thành phần của combo không còn trong thực đơn");
    if (pid === selfId || p.kind === "COMBO")
      throw badRequest(`Không đưa combo vào trong combo (${p.name})`);
  }
}

function summary(p: {
  name: string;
  price: number;
  taxRate: string;
  active: boolean;
  categoryId: string;
}) {
  return {
    ten: p.name,
    gia: p.price,
    thue: TAX_RATE_LABELS[p.taxRate as keyof typeof TAX_RATE_LABELS],
    dang_ban: p.active,
  };
}

type VariantPrice = { name: string; price: number };

/** Giá của món để ghi nhật ký: món có cỡ thì liệt kê từng cỡ. */
const priceText = (price: number, variants: VariantPrice[]) =>
  variants.length ? variants.map((v) => `${v.name} ${formatMoney(v.price)}`).join(", ") : price;

/** Sửa giá niêm yết là thao tác nhạy cảm (KE-HOACH nguyên tắc 7): một dòng nhật ký riêng, gồm giá từng cỡ. */
async function auditPriceChange(
  tx: Tx,
  actor: AuditActor,
  product: { id: string; name: string },
  before: { price: number; variants: VariantPrice[] },
  after: { price: number; variants: VariantPrice[] },
  approvedBy: { id: string; name: string } | null = null,
) {
  const from = priceText(before.price, before.variants);
  const to = priceText(after.price, after.variants);
  if (from === to) return false;
  await writeAudit(tx, actor, {
    action: "product.price_change",
    entityType: "product",
    entityId: product.id,
    entityLabel: `Món ${product.name}`,
    before: { gia: from },
    after: { gia: to },
    approvedBy,
    sensitive: true,
  });
  return true;
}

/** Thêm hoặc sửa món cùng cỡ, topping, ghi chú mẫu, nhãn, ảnh, combo trong một giao dịch. */
export async function saveProduct(actor: AuditActor, productId: string | null, raw: ProductInput) {
  const input = productInputSchema.parse(raw);
  const branchId = actor.branchId;
  const cat = await prisma.category.findFirst({
    where: { id: input.categoryId, branchId, deletedAt: null },
  });
  if (!cat) throw badRequest("Chưa chọn nhóm món");
  if (input.stationId) {
    const s = await prisma.station.findFirst({
      where: { id: input.stationId, branchId, deletedAt: null },
    });
    if (!s) throw badRequest("Không tìm thấy khu chế biến");
  }
  if (input.kind === "COMBO" && input.byWeight) throw badRequest("Combo không bán theo cân được");

  return transaction(async (tx) => {
    const before = productId
      ? await tx.product.findFirst({
          where: { id: productId, branchId, deletedAt: null },
          include: { variants: { where: { deletedAt: null }, orderBy: { sortOrder: "asc" } } },
        })
      : null;
    if (productId && !before) throw notFound("Không tìm thấy món");
    if (before?.serviceConfig && (before.kind !== "COMBO" || input.kind !== "COMBO"))
      throw badRequest("Sửa dịch vụ ở mục Tính giờ và buffet");
    const code = input.code || before?.code || (await newProductCode(tx, branchId));
    const dup = await tx.product.findFirst({
      where: { branchId, code, deletedAt: null, ...(productId ? { NOT: { id: productId } } : {}) },
    });
    if (dup) throw conflict(`Mã món "${code}" đã dùng cho món "${dup.name}"`);
    if (input.kind === "COMBO")
      await validateCombo(tx, branchId, productId, input.combo ?? { items: [], groups: [] });

    const data = {
      code,
      name: input.name,
      categoryId: input.categoryId,
      kind: input.kind,
      unit: input.byWeight ? "kg" : input.unit,
      price: input.price,
      byWeight: input.byWeight,
      taxRate: input.taxRate,
      alcoholTobacco: input.alcoholTobacco,
      stationId: input.stationId ?? null,
      description: input.description || null,
      barcode: input.barcode || null,
      active: input.active,
    };
    let p;
    if (before) {
      p = await tx.product.update({ where: { id: before.id }, data });
    } else {
      const last = await tx.product.aggregate({
        where: { branchId, categoryId: input.categoryId },
        _max: { sortOrder: true },
      });
      p = await tx.product.create({
        data: { ...data, branchId, sortOrder: (last._max.sortOrder ?? 0) + 1 },
      });
    }

    // Cỡ món: sửa theo mã, thêm mới, cỡ bị bỏ thì đánh dấu xóa (giữ cho lịch sử).
    const keep = new Set<string>();
    for (const [i, v] of input.variants.entries()) {
      if (v.id) {
        const updated = await tx.productVariant.updateMany({
          where: { id: v.id, productId: p.id },
          data: {
            name: v.name,
            code: v.code || null,
            price: v.price,
            active: v.active,
            sortOrder: i,
          },
        });
        if (updated.count) {
          keep.add(v.id);
          continue;
        }
      }
      const created = await tx.productVariant.create({
        data: {
          productId: p.id,
          name: v.name,
          code: v.code || null,
          price: v.price,
          active: v.active,
          sortOrder: i,
        },
      });
      keep.add(created.id);
    }
    await tx.productVariant.updateMany({
      where: { productId: p.id, deletedAt: null, id: { notIn: [...keep] } },
      data: { deletedAt: new Date() },
    });

    await tx.productModifierGroup.deleteMany({ where: { productId: p.id } });
    if (input.modifierGroupIds.length) {
      await tx.productModifierGroup.createMany({
        data: input.modifierGroupIds.map((groupId, i) => ({
          groupId,
          productId: p.id,
          sortOrder: i,
        })),
      });
    }
    await tx.noteGroupLink.deleteMany({ where: { productId: p.id } });
    if (input.noteGroupIds.length) {
      await tx.noteGroupLink.createMany({
        data: input.noteGroupIds.map((groupId) => ({ groupId, productId: p.id })),
      });
    }
    await tx.productTag.deleteMany({ where: { productId: p.id } });
    const tags = [...new Set(input.tags)];
    if (tags.length)
      await tx.productTag.createMany({ data: tags.map((tag) => ({ productId: p.id, tag })) });
    if (input.image !== undefined) {
      await tx.productImage.deleteMany({ where: { productId: p.id } });
      if (input.image)
        await tx.productImage.create({ data: { productId: p.id, data: input.image } });
    }

    await tx.comboItem.deleteMany({ where: { comboId: p.id } });
    await tx.comboGroup.deleteMany({ where: { comboId: p.id } });
    if (input.kind === "COMBO" && input.combo) {
      for (const [i, it] of input.combo.items.entries()) {
        await tx.comboItem.create({
          data: {
            comboId: p.id,
            productId: it.productId,
            variantId: it.variantId ?? null,
            quantity: it.quantity,
            sortOrder: i,
          },
        });
      }
      for (const [gi, g] of input.combo.groups.entries()) {
        await tx.comboGroup.create({
          data: {
            comboId: p.id,
            name: g.name,
            minSelect: g.minSelect,
            maxSelect: g.maxSelect,
            sortOrder: gi,
            items: {
              create: g.items.map((it, i) => ({
                productId: it.productId,
                variantId: it.variantId ?? null,
                extraPrice: it.extraPrice,
                sortOrder: i,
              })),
            },
          },
        });
      }
    }

    await writeAudit(tx, actor, {
      action: before ? "product.update" : "product.create",
      entityType: "product",
      entityId: p.id,
      entityLabel: `Món ${p.name}`,
      before: before ? summary(before) : undefined,
      after: summary(p),
    });
    if (before)
      await auditPriceChange(tx, actor, p, before, { price: p.price, variants: input.variants });
    return p;
  });
}

export const listedPriceSchema = z
  .object({
    price: money.optional(), // món không có cỡ
    variants: z
      .array(z.object({ id, price: money }))
      .max(20)
      .default([]),
  })
  .refine((v) => v.price !== undefined || v.variants.length > 0, "Chưa nhập giá mới");

/**
 * Sửa giá niêm yết ngay từ thu ngân (2.6.5, quyết định 75). Quyền và PIN quản lý kiểm tra ở API.
 * Món đã gọi giữ giá cũ; giá riêng của món trong các bảng giá không đổi.
 */
export async function setListedPrice(
  actor: AuditActor,
  productId: string,
  raw: z.input<typeof listedPriceSchema>,
  approvedBy: { id: string; name: string } | null,
) {
  const input = listedPriceSchema.parse(raw);
  return transaction(async (tx) => {
    const p = await tx.product.findFirst({
      where: { id: productId, branchId: actor.branchId, deletedAt: null },
      include: {
        variants: { where: { deletedAt: null, active: true }, orderBy: { sortOrder: "asc" } },
      },
    });
    if (!p) throw notFound("Không tìm thấy món");
    if (p.variants.length && input.price !== undefined)
      throw badRequest(`${p.name} bán theo cỡ, sửa giá từng cỡ`);
    if (input.variants.some((v) => !p.variants.some((x) => x.id === v.id)))
      throw badRequest(`Cỡ món của ${p.name} không còn. Tải lại thực đơn rồi sửa lại.`);
    const after = {
      price: input.price ?? p.price,
      variants: p.variants.map((v) => ({
        id: v.id,
        name: v.name,
        price: input.variants.find((x) => x.id === v.id)?.price ?? v.price,
      })),
    };
    if (after.price !== p.price)
      await tx.product.update({ where: { id: p.id }, data: { price: after.price } });
    for (const v of after.variants)
      if (v.price !== p.variants.find((x) => x.id === v.id)!.price)
        await tx.productVariant.update({ where: { id: v.id }, data: { price: v.price } });
    const changed = await auditPriceChange(tx, actor, p, p, after, approvedBy);
    return { changed };
  });
}

export const bulkSchema = z.object({
  ids: z.array(id).min(1).max(500),
  categoryId: id.optional(),
  taxRate: z.enum(TAX_RATE_CODES).optional(),
  active: z.boolean().optional(),
  // null: theo khu chế biến của nhóm món (1A.3.1)
  stationId: id.nullable().optional(),
});

/**
 * Thao tác hàng loạt trên danh sách món: đổi nhóm, đổi thuế, ngừng bán, mở bán (1A.1.11),
 * đổi khu chế biến (1A.3.1).
 */
export async function bulkUpdateProducts(actor: AuditActor, input: z.infer<typeof bulkSchema>) {
  const data: {
    categoryId?: string;
    taxRate?: (typeof TAX_RATE_CODES)[number];
    active?: boolean;
    stationId?: string | null;
  } = {};
  let stationName: string | null = null;
  if (input.categoryId) {
    const c = await prisma.category.findFirst({
      where: { id: input.categoryId, branchId: actor.branchId, deletedAt: null },
    });
    if (!c) throw badRequest("Không tìm thấy nhóm món");
    data.categoryId = input.categoryId;
  }
  if (input.taxRate) data.taxRate = input.taxRate;
  if (input.active !== undefined) data.active = input.active;
  if (input.stationId !== undefined) {
    if (input.stationId) {
      const st = await prisma.station.findFirst({
        where: { id: input.stationId, branchId: actor.branchId, deletedAt: null },
      });
      if (!st) throw badRequest("Không tìm thấy khu chế biến");
      stationName = st.name;
    }
    data.stationId = input.stationId;
  }
  if (Object.keys(data).length === 0) throw badRequest("Chưa chọn thay đổi");
  return transaction(async (tx) => {
    const r = await tx.product.updateMany({
      where: { id: { in: input.ids }, branchId: actor.branchId, deletedAt: null },
      data,
    });
    await writeAudit(tx, actor, {
      action: "product.bulk",
      entityType: "product",
      entityLabel: `${r.count} món`,
      after: {
        ...(data.categoryId ? { nhom: data.categoryId } : {}),
        ...(data.taxRate ? { thue: TAX_RATE_LABELS[data.taxRate] } : {}),
        ...(data.active !== undefined ? { dang_ban: data.active } : {}),
        ...(data.stationId !== undefined ? { khu: stationName ?? "theo nhóm món" } : {}),
      },
    });
    return { count: r.count };
  });
}

/** Xóa món: ẩn khỏi thực đơn, hóa đơn cũ vẫn giữ tên và giá (1A.1.10). */
export async function deleteProduct(actor: AuditActor, productId: string) {
  const p = await prisma.product.findFirst({
    where: { id: productId, branchId: actor.branchId, deletedAt: null },
  });
  if (!p) throw notFound("Không tìm thấy món");
  const inCombo = await prisma.comboItem.count({
    where: { productId, combo: { deletedAt: null } },
  });
  const inGroup = await prisma.comboGroupItem.count({
    where: { productId, group: { combo: { deletedAt: null } } },
  });
  if (inCombo + inGroup > 0)
    throw conflict("Món đang nằm trong combo, bỏ khỏi combo trước khi xóa");
  await transaction(async (tx) => {
    await tx.product.update({
      where: { id: productId },
      data: { deletedAt: new Date(), active: false },
    });
    await writeAudit(tx, actor, {
      action: "product.delete",
      entityType: "product",
      entityId: productId,
      entityLabel: `Món ${p.name}`,
      before: summary(p),
    });
  });
}

/** Thời điểm tự mở lại món hết: lần tới của giờ cài đặt (mặc định giờ cắt ngày). */
export async function soldOutResetAt(branchId: string, now = new Date()): Promise<Date> {
  const s = await getSettings(branchId);
  const reset = s["menu.soldOutResetAt"] || s["day.cutoff"];
  const day = businessDay(now, reset, s["day.timezone"]);
  return businessDayRange(day, reset, s["day.timezone"]).end;
}

/**
 * Bật tắt hết món tạm thời (1A.4.20, 1A.5.15, 2.3.6): thu ngân và bếp dùng chung một trạng thái.
 * Mặc định tự mở lại đầu ngày bán hàng mới; "manual" giữ tới khi có người mở lại (quyết định 62).
 */
export async function setSoldOut(
  actor: AuditActor,
  productId: string,
  soldOut: boolean,
  mode: "day" | "manual" = "day",
) {
  const p = await prisma.product.findFirst({
    where: { id: productId, branchId: actor.branchId, deletedAt: null },
  });
  if (!p) throw notFound("Không tìm thấy món");
  const now = new Date();
  const until = !soldOut
    ? null
    : mode === "manual"
      ? SOLD_OUT_MANUAL_UNTIL
      : await soldOutResetAt(actor.branchId);
  const wasSoldOut = !!p.soldOutUntil && p.soldOutUntil > now;
  const notice = await transaction(async (tx) => {
    await tx.product.update({
      where: { id: productId },
      data: {
        soldOutUntil: until,
        soldOutAt: soldOut ? now : null,
        soldOutBy: soldOut ? actor.userId : null,
      },
    });
    await writeAudit(tx, actor, {
      action: soldOut ? "product.sold_out" : "product.back_in_stock",
      entityType: "product",
      entityId: productId,
      entityLabel: `Món ${p.name}`,
      after: soldOut ? { het_den: mode === "manual" ? "khi mở lại" : until } : undefined,
    });
    // Báo mọi máy thu ngân khi món chuyển sang hết hoặc bán lại (2.5.2, quyết định 68)
    return soldOut === wasSoldOut
      ? null
      : createSoldOutNotice(tx, actor, { id: p.id, name: p.name }, soldOut, mode, now);
  });
  if (notice) publishNotices(actor.branchId, [notice]);
  return { soldOutUntil: until, noticeId: notice };
}
