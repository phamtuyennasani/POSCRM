import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { businessDay, localParts } from "@/lib/business-day";
import { badRequest, notFound } from "@/lib/errors";
import { formatMoney } from "@/lib/format";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { getSettings } from "@/modules/settings/settings";
import { listChannels } from "./channels";
import { scopeText, type PriceListScope, type PriceListView, type PriceRow } from "./shared";

// Bảng giá (2.6.2, 2.6.3, KE-HOACH 5.3): khai báo phạm vi, giá riêng từng món và từng cỡ, so sánh.

type Db = Tx | typeof prisma;

const id = z.string().length(26);
const dayField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ")
  .refine((d) => {
    const at = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(d);
  }, "Ngày không hợp lệ");
const timeField = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ không hợp lệ");

export const priceListSchema = z
  .object({
    name: z.string().trim().min(1, "Chưa nhập tên bảng giá").max(100),
    dateFrom: dayField.nullable().default(null),
    dateTo: dayField.nullable().default(null),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    timeFrom: timeField.nullable().default(null),
    timeTo: timeField.nullable().default(null),
    customerGroupIds: z.array(id).max(100).default([]),
    areaIds: z.array(id).max(50).default([]),
    channelIds: z.array(id).max(50).default([]),
    active: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (v.dateFrom && v.dateTo && v.dateFrom > v.dateTo)
      issue("dateTo", "Ngày kết thúc trước ngày bắt đầu");
    if (!!v.timeFrom !== !!v.timeTo) issue("timeTo", "Nhập đủ giờ bắt đầu và giờ kết thúc");
    if (v.timeFrom && v.timeFrom === v.timeTo)
      issue("timeTo", "Giờ kết thúc phải khác giờ bắt đầu");
  });

type Row = Awaited<ReturnType<typeof prisma.priceList.findFirstOrThrow>>;

const scopeOf = (r: Row): PriceListScope => ({
  id: r.id,
  name: r.name,
  dateFrom: r.dateFrom,
  dateTo: r.dateTo,
  weekdays: r.weekdays as number[],
  timeFrom: r.timeFrom,
  timeTo: r.timeTo,
  customerGroupIds: (r.customerGroupIds ?? []) as string[],
  areaIds: r.areaIds as string[],
  channelIds: r.channelIds as string[],
  active: r.active,
});

/** Bảng giá đang dùng, theo thứ tự trên trang quản lý. */
export async function activePriceLists(branchId: string, db: Db = prisma) {
  const rows = await db.priceList.findMany({
    where: { branchId, deletedAt: null, active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(scopeOf);
}

export async function listPriceLists(branchId: string): Promise<PriceListView[]> {
  const rows = await prisma.priceList.findMany({
    where: { branchId, deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { _count: { select: { items: true } } },
  });
  return rows.map((r) => ({ ...scopeOf(r), itemCount: r._count.items }));
}

/** Giá riêng của các bảng đang dùng, cho màn gọi món: { mã bảng: { mã món hoặc mã cỡ: giá } }. */
export async function activeListPrices(branchId: string) {
  const rows = await prisma.priceList.findMany({
    where: { branchId, deletedAt: null, active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { items: { select: { targetId: true, price: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    prices: Object.fromEntries(r.items.map((i) => [i.targetId, i.price])) as Record<string, number>,
  }));
}

/** Bảng so sánh: mọi món, từng cỡ, giá niêm yết và giá riêng ở từng bảng giá. */
export async function priceTable(branchId: string): Promise<PriceRow[]> {
  const products = await prisma.product.findMany({
    where: { branchId, deletedAt: null, category: { deletedAt: null } },
    orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
    include: {
      variants: { where: { deletedAt: null, active: true }, orderBy: { sortOrder: "asc" } },
      listPrices: { where: { priceList: { deletedAt: null } } },
    },
  });
  return products.flatMap((p) => {
    const row = (targetId: string, name: string, code: string, listed: number): PriceRow => ({
      targetId,
      productId: p.id,
      code,
      name,
      unit: p.unit,
      categoryId: p.categoryId,
      listed,
      active: p.active,
      prices: Object.fromEntries(
        p.listPrices.filter((x) => x.targetId === targetId).map((x) => [x.priceListId, x.price]),
      ),
    });
    return p.variants.length
      ? p.variants.map((v) => row(v.id, `${p.name} (${v.name})`, v.code || p.code, v.price))
      : [row(p.id, p.name, p.code, p.price)];
  });
}

/** Dữ liệu trang "Kênh bán, bảng giá", kèm ngày và giờ quán để hiện bảng nào đang áp dụng. */
export async function priceListPage(branchId: string) {
  const channels = await listChannels(branchId);
  const [lists, rows, areas, categories, settings] = await Promise.all([
    listPriceLists(branchId),
    priceTable(branchId),
    prisma.area.findMany({
      where: { branchId, deletedAt: null },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
    prisma.category.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, parentId: true },
    }),
    getSettings(branchId),
  ]);
  const now = new Date();
  const p = localParts(now, settings["day.timezone"]);
  return {
    channels,
    lists,
    rows,
    areas,
    groups: await prisma.customerGroup.findMany({
      where: { branchId },
      select: { id: true, name: true },
    }),
    categories,
    now: {
      day: businessDay(now, settings["day.cutoff"], settings["day.timezone"]),
      minutes: p.hour * 60 + p.minute,
    },
  };
}
export type PriceListPage = Awaited<ReturnType<typeof priceListPage>>;

async function names(tx: Tx, branchId: string) {
  const [areas, channels] = await Promise.all([
    tx.area.findMany({ where: { branchId } }),
    tx.salesChannel.findMany({ where: { branchId } }),
  ]);
  return {
    areas,
    channels,
    area: (x: string) => areas.find((a) => a.id === x)?.name ?? "khu đã xóa",
    channel: (x: string) => channels.find((c) => c.id === x)?.name ?? "kênh đã xóa",
  };
}

export async function savePriceList(
  actor: AuditActor,
  listId: string | null,
  raw: z.input<typeof priceListSchema>,
) {
  const input = priceListSchema.parse(raw);
  return transaction(async (tx) => {
    const before = listId
      ? await tx.priceList.findFirst({
          where: { id: listId, branchId: actor.branchId, deletedAt: null },
        })
      : null;
    if (listId && !before) throw notFound("Không tìm thấy bảng giá");
    const n = await names(tx, actor.branchId);
    const bad = <T extends { id: string; deletedAt: Date | null }>(ids: string[], rows: T[]) =>
      ids.some((x) => !rows.some((r) => r.id === x && !r.deletedAt));
    if (
      input.customerGroupIds.length !==
      (await tx.customerGroup.count({
        where: { branchId: actor.branchId, id: { in: input.customerGroupIds } },
      }))
    )
      throw badRequest("Nhóm khách không hợp lệ");
    if (bad(input.areaIds, n.areas)) throw badRequest("Có khu vực không còn");
    if (bad(input.channelIds, n.channels)) throw badRequest("Có kênh bán không còn");
    const last = await tx.priceList.aggregate({
      where: { branchId: actor.branchId },
      _max: { sortOrder: true },
    });
    const row = before
      ? await tx.priceList.update({ where: { id: before.id }, data: input })
      : await tx.priceList.create({
          data: { ...input, branchId: actor.branchId, sortOrder: (last._max.sortOrder ?? 0) + 1 },
        });
    const view = (r: Row) => ({
      ten: r.name,
      pham_vi: scopeText(scopeOf(r), n),
      dang_dung: r.active,
    });
    await writeAudit(tx, actor, {
      action: "price_list.save",
      entityType: "price_list",
      entityId: row.id,
      entityLabel: `Bảng giá ${row.name}`,
      before: before ? view(before) : null,
      after: view(row),
    });
    return { id: row.id };
  });
}

/** Xóa bảng giá: món đã gọi giữ nguyên giá, đơn đang chọn bảng này quay về tự động. */
export async function deletePriceList(actor: AuditActor, listId: string) {
  return transaction(async (tx) => {
    const row = await tx.priceList.findFirst({
      where: { id: listId, branchId: actor.branchId, deletedAt: null },
      include: { _count: { select: { items: true } } },
    });
    if (!row) throw notFound("Không tìm thấy bảng giá");
    await tx.priceList.update({
      where: { id: listId },
      data: { deletedAt: new Date(), active: false },
    });
    await writeAudit(tx, actor, {
      action: "price_list.delete",
      entityType: "price_list",
      entityId: listId,
      entityLabel: `Bảng giá ${row.name}`,
      before: { ten: row.name, so_gia: row._count.items },
      sensitive: true,
    });
    return { ok: true };
  });
}

export const priceItemsSchema = z.object({
  items: z
    .array(
      z.object({
        targetId: id,
        // null: bỏ giá riêng, bán theo giá niêm yết
        price: z.number().int().min(0).max(1_000_000_000).nullable(),
      }),
    )
    .min(1, "Chưa sửa giá nào")
    .max(5000),
});

/**
 * Lưu các giá vừa sửa của một bảng (2.6.3). Chỉ gửi ô đã đổi nên hai người sửa hai nhóm món cùng lúc
 * không ghi đè nhau. Đổi giá là thao tác nhạy cảm, nhật ký ghi từng món (tối đa 50 món mỗi lần lưu).
 */
export async function savePriceItems(
  actor: AuditActor,
  listId: string,
  raw: z.input<typeof priceItemsSchema>,
) {
  const { items } = priceItemsSchema.parse(raw);
  return transaction(async (tx) => {
    // Khóa bảng giá trước khi đọc: hai lần lưu cùng lúc, lần sau thấy đúng giá lần trước vừa ghi
    await tx.$queryRaw`SELECT id FROM price_lists WHERE id = ${listId} FOR UPDATE`;
    const list = await tx.priceList.findFirst({
      where: { id: listId, branchId: actor.branchId, deletedAt: null },
    });
    if (!list) throw notFound("Không tìm thấy bảng giá");
    const wanted = new Map(items.map((i) => [i.targetId, i.price]));
    const targets = [...wanted.keys()];
    const [products, variants, existing] = await Promise.all([
      tx.product.findMany({
        where: { id: { in: targets }, branchId: actor.branchId, deletedAt: null },
        select: { id: true, name: true, price: true },
      }),
      tx.productVariant.findMany({
        where: {
          id: { in: targets },
          deletedAt: null,
          product: { branchId: actor.branchId, deletedAt: null },
        },
        include: { product: { select: { name: true } } },
      }),
      tx.priceListItem.findMany({ where: { priceListId: listId, targetId: { in: targets } } }),
    ]);
    const info = new Map([
      ...products.map((p) => [p.id, { productId: p.id, name: p.name, listed: p.price }] as const),
      ...variants.map(
        (v) =>
          [
            v.id,
            { productId: v.productId, name: `${v.product.name} (${v.name})`, listed: v.price },
          ] as const,
      ),
    ]);
    const changes: { name: string; from: number | null; to: number | null }[] = [];
    for (const [targetId, price] of wanted) {
      const t = info.get(targetId);
      if (!t) throw badRequest("Có món không còn trong thực đơn. Tải lại trang rồi nhập lại.");
      const cur = existing.find((e) => e.targetId === targetId);
      if ((cur?.price ?? null) === price) continue;
      if (price === null) await tx.priceListItem.delete({ where: { id: cur!.id } });
      else if (cur) await tx.priceListItem.update({ where: { id: cur.id }, data: { price } });
      else
        await tx.priceListItem.create({
          data: { priceListId: listId, productId: t.productId, targetId, price },
        });
      changes.push({ name: t.name, from: cur?.price ?? null, to: price });
    }
    if (changes.length) {
      const text = (key: "from" | "to") => {
        const shown = changes
          .slice(0, 50)
          .map((c) => `${c.name}: ${c[key] === null ? "giá niêm yết" : formatMoney(c[key])}`)
          .join("; ");
        return changes.length > 50 ? `${shown}; và ${changes.length - 50} món khác` : shown;
      };
      await writeAudit(tx, actor, {
        action: "price_list.prices",
        entityType: "price_list",
        entityId: listId,
        entityLabel: `Bảng giá ${list.name}`,
        before: { gia: text("from") },
        after: { gia: text("to"), so_gia: changes.length },
        sensitive: true,
      });
    }
    return { changed: changes.length };
  });
}
