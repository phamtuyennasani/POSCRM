import { dictionary } from "@/modules/extensions/translations";
import { Prisma } from "@/generated/prisma/client";
import "server-only";
import { shopOrigin } from "@/modules/access/zone";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { env } from "@/lib/env";
import { badRequest, forbidden, ruleViolation } from "@/lib/errors";
import { localParts, businessDay } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { channelOfOrder, listChannels } from "@/modules/price-lists/channels";
import { activePriceLists } from "@/modules/price-lists/price-lists";
import { resolvePriceList } from "@/modules/price-lists/shared";
import { pricesIn, priceLookup } from "@/modules/price-lists/order-pricing";
import type { GuestPolicy } from "@/generated/prisma/client";
import { runIdempotent } from "@/modules/system/idempotency";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
export const geo = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export const policySchema = z.object({
  enabled: z.boolean(),
  autoSend: z.boolean(),
  booking: z.boolean(),
  invoice: z.boolean(),
  voice: z.boolean(),
  autoPay: z.boolean(),
  radius: z.int().min(0).max(5000),
  lat: geo.shape.lat.nullable(),
  lng: geo.shape.lng.nullable(),
  hidden: z.array(z.string().length(26)).max(5000),
  rotate: z.boolean().default(false),
});
export async function configure(
  actor: AuditActor,
  input: z.infer<typeof policySchema>,
  key: string,
) {
  const { branchId, userId } = actor;
  if (!userId) throw forbidden();
  const { rotate, ...data } = input;
  if (data.radius && (data.lat == null || data.lng == null)) throw badRequest("Thiếu vị trí quán");
  return runIdempotent(key, actor, "guest.settings", input, async (tx) => {
    const updated = await tx.guestPolicy.upsert({
      where: { branchId },
      create: { ...data, branchId, operatorId: userId },
      update: { ...data, operatorId: userId, revision: rotate ? { increment: 1 } : undefined },
    });
    if (rotate || !data.enabled)
      await tx.qrOrderRequest.updateMany({
        where: { branchId, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
    if (!data.invoice)
      await tx.guestForm.updateMany({
        where: { branchId, kind: "INVOICE", status: "PENDING" },
        data: { status: "EXPIRED" },
      });
    await writeAudit(tx, actor, {
      action: "guest.settings",
      entityType: "branch",
      entityId: branchId,
      after: input,
      sensitive: true,
    });
    return { revision: updated.revision };
  });
}
export function signed(p: Pick<GuestPolicy, "branchId" | "revision">, id: string) {
  const base = [p.branchId, p.revision, id].join(".");
  const sig = createHmac("sha256", env().APP_SECRET)
    .update("poscrm.guest.v1." + base)
    .digest("base64url");
  return base + "." + sig;
}
export function guestBase() {
  return process.env.POS_GUEST_HOST
    ? "https://" + process.env.POS_GUEST_HOST
    : (shopOrigin() ?? (process.env.POS_LAN_URL ?? "").replace(/\/$/, ""));
}
export async function verify(db: Tx, code: string) {
  const [branchId, , id] = code.split(".");
  if (!branchId || !id || code.length > 150) throw forbidden("Mã QR không hợp lệ");
  const p = await db.guestPolicy.findUnique({ where: { branchId } });
  const raw = Buffer.from(code);
  const expected = Buffer.from(p ? signed(p, id) : "");
  if (
    !p ||
    expected.length !== raw.length ||
    !timingSafeEqual(expected, raw) ||
    !(await db.branch.count({ where: { id: branchId, active: true, deletedAt: null } }))
  )
    throw forbidden("Mã QR không còn hiệu lực");
  return { p, id };
}
export function near(
  p: Pick<GuestPolicy, "lat" | "lng" | "radius">,
  location?: z.infer<typeof geo>,
) {
  if (!p.radius) return;
  if (!location || p.lat === null || p.lng === null)
    throw forbidden("Hãy cho phép xác định vị trí để gửi yêu cầu");
  const rad = Math.PI / 180;
  const a =
    Math.sin(((location.lat - p.lat) * rad) / 2) ** 2 +
    Math.cos(p.lat * rad) *
      Math.cos(location.lat * rad) *
      Math.sin(((location.lng - p.lng) * rad) / 2) ** 2;
  if (12742000 * Math.asin(Math.min(1, Math.sqrt(a))) > p.radius)
    throw forbidden("Bạn đang ở ngoài phạm vi gọi món của quán");
}
export async function tableContext(db: Tx, p: GuestPolicy, id: string) {
  if (!p.enabled) throw ruleViolation("Quán đang tạm dừng gọi món bằng QR");
  const table = await db.diningTable.findFirst({
    where: {
      id,
      branchId: p.branchId,
      active: true,
      deletedAt: null,
      area: { active: true, deletedAt: null },
    },
    include: {
      area: true,
      orderTables: { where: { releasedAt: null, order: { status: "OPEN" } } },
    },
  });
  if (!table) throw badRequest("Bàn không còn phục vụ");
  if (table.orderTables.length > 1) throw ruleViolation("Bàn có nhiều đơn, vui lòng gọi nhân viên");
  return { table, orderId: table.orderTables[0]?.orderId ?? null };
}
export async function menuData(tx: Tx, p: GuestPolicy, tableId: string) {
  const { table, orderId } = await tableContext(tx, p, tableId);
  return menuForChannel(tx, p, table, orderId);
}
export async function menuForChannel(
  tx: Tx,
  p: Pick<GuestPolicy, "branchId" | "hidden" | "autoSend" | "radius">,
  table?: { areaId: string; name: string; area: { name: string } },
  orderId?: string | null,
) {
  const branchId = p.branchId,
    now = new Date(),
    s = await getSettings(branchId);
  const available = { active: true, deletedAt: null };
  const [branch, cats, groups, products] = await Promise.all([
    tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { name: true } }),
    tx.category.findMany({ where: { branchId, ...available }, include: { modifierLinks: true } }),
    tx.modifierGroup.findMany({
      where: { branchId, ...available },
      include: { modifiers: { where: available, orderBy: { sortOrder: "asc" } } },
      orderBy: { sortOrder: "asc" },
    }),
    tx.product.findMany({
      where: {
        branchId,
        ...available,
        id: { notIn: p.hidden as string[] },
        category: available,
        OR: [{ soldOutUntil: null }, { soldOutUntil: { lte: now } }],
        kind: { in: ["NORMAL", "COMBO"] },
        serviceConfig: { equals: Prisma.DbNull },
        comboGroups: { none: {} },
        comboItems: {
          none: {
            product: {
              OR: [{ active: false }, { deletedAt: { not: null } }, { soldOutUntil: { gt: now } }],
            },
          },
        },
      },
      include: {
        images: { take: 1, orderBy: { sortOrder: "asc" } },
        modifierLinks: true,
        variants: { where: available, orderBy: { sortOrder: "asc" } },
      },
      orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  const local = localParts(now, s["day.timezone"]);
  const lists = orderId ? [] : await activePriceLists(branchId, tx);
  const { current } = resolvePriceList(lists, {
    areaIds: table ? [table.areaId] : [],
    day: businessDay(now, s["day.cutoff"], s["day.timezone"]),
    minutes: local.hour * 60 + local.minute,
    channelId: lists.length
      ? (channelOfOrder(await listChannels(branchId, tx), {
          type: table ? "DINE_IN" : "TAKEAWAY",
          channelId: null,
        })?.id ?? null)
      : null,
  });
  const prices = await pricesIn(
    tx,
    current?.id ?? null,
    products.flatMap((v) => [v.id, ...v.variants.map((i) => i.id)]),
  );
  const getPrice = orderId ? await priceLookup(tx, orderId, products, now) : null;
  const price = (v: { id: string; price: number }, variant?: { id: string; price: number }) =>
    getPrice
      ? getPrice(v, variant).unitPrice
      : (prices.get((variant ?? v).id) ?? (variant ?? v).price);
  const items = products.map((v) => {
    const ids = new Set(v.modifierLinks.map((l) => l.groupId)),
      visited = new Set<string>();
    const cat = cats.find((c) => c.id === v.categoryId);
    let parent = cat;
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id);
      parent.modifierLinks.forEach((l) => ids.add(l.groupId));
      const parentId: string | null = parent.parentId;
      parent = cats.find((c) => c.id === parentId);
    }
    return {
      id: v.id,
      name: v.name,
      categoryId: v.categoryId,
      category: cat?.name ?? "",
      description: v.description,
      unit: v.unit,
      weight: v.byWeight,
      price: price(v),
      image: v.images[0]?.data ?? null,
      variants: v.variants.map((i) => ({ id: i.id, name: i.name, price: price(v, i) })),
      groups: groups
        .filter((g) => ids.has(g.id))
        .map((g) => ({
          id: g.id,
          name: g.name,
          min: g.minSelect,
          max: g.maxSelect,
          options: g.modifiers.map((m) => ({ id: m.id, name: m.name, price: m.price })),
        })),
    };
  });
  return {
    name: branch.name,
    table: table?.name ?? "",
    area: table?.area.name ?? "",
    items,
    auto: p.autoSend,
    location: !!p.radius,
    tax: s["tax.pricesIncludeTax"],
  };
}
export async function publicMenu(code: string) {
  const { p, id } = await verify(prisma, code);
  const m = await menuData(prisma, p, id);
  const ids = m.items.flatMap((i) => [
    i.id,
    i.categoryId,
    ...i.variants.map((v) => v.id),
    ...i.groups.flatMap((g) => [g.id, ...g.options.map((o) => o.id)]),
  ]);
  return { ...m, dictionary: await dictionary(p.branchId, ids) };
}
