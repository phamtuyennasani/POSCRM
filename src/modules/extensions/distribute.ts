import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { newId } from "@/lib/id";
import { ruleViolation } from "@/lib/errors";
import { ruleSchema } from "@/modules/crm/discounts";
import { serviceConfig } from "./time";
import { listChannels } from "@/modules/price-lists/channels";

// Chỉ cập nhật bản sao đã tạo từ đúng nguồn. Không nhận ID bản đích do trình duyệt cung cấp.
export async function distribute(tx: Tx, source: string, dest: string) {
  const branchId = dest,
    key = { branchId, name: "copy:" + source };
  const row = await tx.extensionSetting.findUnique({ where: { branchId_name: key } });
  const ids: Record<string, string> = row ? (row.value as Record<string, string>) : {};
  const mapped = (id: string) => (ids[id] ??= newId());
  const ref = (id: string | null) => (id ? mapped(id) : null);
  const where = { branchId: source, deletedAt: null };
  const [stations, cats, groups, products, lists, offers, fees, areas, channels] =
    await Promise.all([
      tx.station.findMany({ where }),
      tx.category.findMany({ where }),
      tx.modifierGroup.findMany({
        where,
        include: { modifiers: { where: { deletedAt: null } }, links: true },
      }),
      tx.product.findMany({
        where,
        include: {
          // Cỡ đã xóa vẫn có thể được tham chiếu trong cấu hình combo đang dùng.
          // Sao chép cả liên kết này với trạng thái ẩn để không tạo khóa ngoại mồ côi.
          variants: {
            where: {
              OR: [
                { deletedAt: null },
                { comboItems: { some: { combo: where } } },
                { comboGroupItems: { some: { group: { combo: where } } } },
              ],
            },
          },
          comboItems: true,
          comboGroups: { include: { items: true } },
          images: true,
        },
      }),
      tx.priceList.findMany({ where, include: { items: true } }),
      tx.promotion.findMany({ where: { branchId: source }, include: { rule: true } }),
      tx.surcharge.findMany({ where }),
      tx.area.findMany({ where }),
      tx.salesChannel.findMany({ where }),
    ]);
  const codes = await tx.product.findMany({
    where: { branchId, code: { in: products.map((p) => p.code) } },
    select: { code: true, id: true },
  });
  for (const p of products)
    if (codes.some((c) => c.code === p.code && c.id !== ids[p.id]))
      throw ruleViolation("Chi nhánh nhận đã có mã món riêng " + p.code);
  for (const s of stations) {
    const id = mapped(s.id),
      data = { name: s.name, active: s.active, sortOrder: s.sortOrder };
    await tx.station.upsert({ where: { id }, create: { branchId, id, ...data }, update: data });
  }
  for (const c of cats) {
    const id = mapped(c.id),
      data = {
        name: c.name,
        active: c.active,
        sortOrder: c.sortOrder,
        stationId: ref(c.stationId),
      };
    await tx.category.upsert({ where: { id }, create: { branchId, id, ...data }, update: data });
  }
  for (const c of cats)
    await tx.category.update({ where: { id: mapped(c.id) }, data: { parentId: ref(c.parentId) } });
  for (const p of products) {
    const id = mapped(p.id),
      policy = p.serviceConfig ? serviceConfig.parse(p.serviceConfig) : null;
    if (policy?.kind === "BUFFET_TICKET")
      policy.limits = policy.limits.map((g) => ({ ...g, categoryId: mapped(g.categoryId) }));
    const data = {
      name: p.name,
      code: p.code,
      kind: p.kind,
      unit: p.unit,
      price: p.price,
      byWeight: p.byWeight,
      taxRate: p.taxRate,
      alcoholTobacco: p.alcoholTobacco,
      stationId: ref(p.stationId),
      categoryId: mapped(p.categoryId),
      description: p.description,
      barcode: p.barcode,
      active: p.active,
      sortOrder: p.sortOrder,
      kitchenHidden: p.kitchenHidden,
      serviceConfig: policy ?? Prisma.DbNull,
    };
    await tx.product.upsert({ where: { id }, create: { branchId, id, ...data }, update: data });
    for (const v of p.variants) {
      const vid = mapped(v.id),
        values = {
          name: v.name,
          code: v.code,
          price: v.price,
          sortOrder: v.sortOrder,
          active: !v.deletedAt && v.active,
          ...(v.deletedAt ? { deletedAt: v.deletedAt } : {}),
        };
      await tx.productVariant.upsert({
        where: { id: vid },
        create: { id: vid, productId: id, ...values },
        update: values,
      });
    }
    await tx.productImage.deleteMany({ where: { productId: id } });
    if (p.images.length)
      await tx.productImage.createMany({
        data: p.images.map((i) => ({ productId: id, sortOrder: i.sortOrder, data: i.data })),
      });
  }
  for (const p of products.filter((p) => p.kind === "COMBO")) {
    const comboId = mapped(p.id);
    await tx.comboItem.deleteMany({ where: { comboId } });
    await tx.comboGroup.deleteMany({ where: { comboId } });
    for (const l of p.comboItems)
      await tx.comboItem.create({
        data: {
          comboId,
          productId: mapped(l.productId),
          variantId: ref(l.variantId),
          quantity: l.quantity,
          sortOrder: l.sortOrder,
        },
      });
    for (const g of p.comboGroups)
      await tx.comboGroup.create({
        data: {
          comboId,
          name: g.name,
          minSelect: g.minSelect,
          maxSelect: g.maxSelect,
          sortOrder: g.sortOrder,
          items: {
            create: g.items.map((l) => ({
              productId: mapped(l.productId),
              variantId: ref(l.variantId),
              extraPrice: l.extraPrice,
              sortOrder: l.sortOrder,
            })),
          },
        },
      });
  }
  for (const g of groups) {
    const id = mapped(g.id),
      data = {
        name: g.name,
        active: g.active,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        allowQuantity: g.allowQuantity,
        sortOrder: g.sortOrder,
      };
    await tx.modifierGroup.upsert({
      where: { id },
      create: { branchId, id, ...data },
      update: data,
    });
    for (const m of g.modifiers) {
      const mid = mapped(m.id),
        values = { name: m.name, active: m.active, price: m.price, sortOrder: m.sortOrder };
      await tx.modifier.upsert({
        where: { id: mid },
        create: { id: mid, groupId: id, ...values },
        update: values,
      });
    }
    await tx.productModifierGroup.deleteMany({ where: { groupId: id } });
    for (const l of g.links)
      if (
        (l.productId && products.some((p) => p.id === l.productId)) ||
        (l.categoryId && cats.some((c) => c.id === l.categoryId))
      )
        await tx.productModifierGroup.create({
          data: {
            groupId: id,
            productId: ref(l.productId),
            categoryId: ref(l.categoryId),
            sortOrder: l.sortOrder,
          },
        });
  }
  const targetAreas = await tx.area.findMany({ where: { branchId, deletedAt: null } });
  const targetChannels = await listChannels(branchId, tx);
  for (const a of areas) {
    const b = targetAreas.find((t) => t.name === a.name);
    if (b) ids[a.id] = b.id;
  }
  for (const c of channels) {
    const t = targetChannels.find((t) => t.name === c.name && t.kind === c.kind);
    if (t) ids[c.id] = t.id;
  }
  let skipped = 0;
  const remap = (list: unknown) => (list as string[]).map((id) => ids[id]);
  for (const l of lists) {
    const areaIds = remap(l.areaIds),
      channelIds = remap(l.channelIds);
    if (
      (l.customerGroupIds as string[] | null)?.length ||
      [...areaIds, ...channelIds].some((id) => !id) ||
      l.items.some((i) => !ids[i.targetId])
    ) {
      skipped++;
      continue;
    }
    const id = mapped(l.id),
      data = {
        name: l.name,
        dateFrom: l.dateFrom,
        dateTo: l.dateTo,
        weekdays: l.weekdays as number[],
        timeFrom: l.timeFrom,
        timeTo: l.timeTo,
        areaIds,
        channelIds,
        active: l.active,
        sortOrder: l.sortOrder,
      };
    await tx.priceList.upsert({ where: { id }, create: { id, branchId, ...data }, update: data });
    await tx.priceListItem.deleteMany({ where: { priceListId: id } });
    if (l.items.length)
      await tx.priceListItem.createMany({
        data: l.items.map((i) => ({
          priceListId: id,
          productId: mapped(i.productId),
          targetId: mapped(i.targetId),
          price: i.price,
        })),
      });
  }
  for (const p of offers) {
    const parsed = ruleSchema.safeParse(p.rule?.config);
    if (!parsed.success || p.coded || parsed.data.groupId || parsed.data.tierId) {
      skipped++;
      continue;
    }
    const d = parsed.data,
      config = {
        ...d,
        products: remap(d.products),
        categories: remap(d.categories),
        gifts: remap(d.gifts),
      };
    if ([...config.products, ...config.categories, ...config.gifts].some((v) => !v)) {
      skipped++;
      continue;
    }
    const id = mapped(p.id),
      data = {
        name: p.name,
        active: p.active,
        budget: p.budget,
        perCustomer: p.perCustomer,
        stack: p.stack,
      };
    await tx.promotion.upsert({ where: { id }, create: { id, branchId, ...data }, update: data });
    await tx.promotionRule.upsert({
      where: { promotionId: id },
      create: { branchId, promotionId: id, config },
      update: { config },
    });
  }
  for (const f of fees) {
    const areaIds = remap(f.areaIds);
    if (areaIds.some((id) => !id)) {
      skipped++;
      continue;
    }
    const id = mapped(f.id),
      data = {
        name: f.name,
        type: f.type,
        value: f.value,
        taxRate: f.taxRate,
        autoApply: f.autoApply,
        orderTypes: f.orderTypes as string[],
        areaIds,
        active: f.active,
        sortOrder: f.sortOrder,
      };
    await tx.surcharge.upsert({ where: { id }, create: { branchId, id, ...data }, update: data });
  }
  await tx.extensionSetting.upsert({
    where: { branchId_name: key },
    create: { ...key, value: ids },
    update: { value: ids },
  });
  return { products: products.length, skipped };
}
