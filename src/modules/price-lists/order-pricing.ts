import "server-only";
import { member } from "@/modules/crm/profiles";
import { prisma, type Tx } from "@/lib/db";
import { businessDay, localParts, parseCutoff } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { channelOfOrder, listChannels } from "./channels";
import { activePriceLists } from "./price-lists";
import {
  minutesToNextChange,
  mismatchOf,
  resolvePriceList,
  type MatchContext,
  type PriceListScope,
  type StoredChoice,
} from "./shared";

// Bảng giá của một đơn (2.6.4, KE-HOACH 5.3): bảng nào áp cho món gọi lúc này, giá của từng món.
// Giá chốt lúc gọi món nên chỉ món gọi sau mới theo bảng mới. Đổi bảng giá cho đơn ở change.ts.

type Db = Tx | typeof prisma;

export async function pricingContext(db: Db, orderId: string, now: Date) {
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { tables: { where: { releasedAt: null }, include: { table: true } } },
  });
  const lists = await activePriceLists(order.branchId, db);
  const choice: StoredChoice = { mode: order.priceListMode, listId: order.priceListId };
  const s = await getSettings(order.branchId);
  const p = localParts(now, s["day.timezone"]);
  const cut = parseCutoff(s["day.cutoff"]);
  const ctx: MatchContext = {
    day: businessDay(now, s["day.cutoff"], s["day.timezone"]),
    minutes: p.hour * 60 + p.minute,
    customerGroupIds:
      order.customerId && lists.some((l) => l.customerGroupIds?.length)
        ? (await member(db, order.branchId, order.customerId)).groupIds
        : [],
    areaIds: order.tables.map((t) => t.table.areaId),
    channelId: lists.length
      ? (channelOfOrder(await listChannels(order.branchId, db), order)?.id ?? null)
      : null,
  };
  return { lists, choice, ctx, second: p.second, cutoff: cut.hour * 60 + cut.minute };
}

export interface LinePrice {
  unitPrice: number;
  listedPrice: number;
  priceListId: string | null; // null: giá niêm yết
}

/** Giá riêng trong một bảng, theo mã món hoặc mã cỡ. */
export async function pricesIn(db: Db, listId: string | null, targetIds: string[]) {
  if (!listId || !targetIds.length) return new Map<string, number>();
  const rows = await db.priceListItem.findMany({
    where: { priceListId: listId, targetId: { in: targetIds } },
  });
  return new Map(rows.map((r) => [r.targetId, r.price]));
}

/** Hàm tra giá cho các món đang gọi vào đơn, theo bảng giá áp lúc này. */
export async function priceLookup(
  tx: Tx,
  orderId: string,
  products: { id: string; variants: { id: string }[] }[],
  now: Date,
) {
  const { lists, choice, ctx } = await pricingContext(tx, orderId, now);
  const { current } = resolvePriceList(lists, ctx, choice);
  const prices = await pricesIn(
    tx,
    current?.id ?? null,
    products.flatMap((p) => [p.id, ...p.variants.map((v) => v.id)]),
  );
  return (product: { id: string; price: number }, variant?: { id: string; price: number } | null) =>
    linePrice(prices, current?.id ?? null, variant ?? product);
}

export function linePrice(
  prices: Map<string, number>,
  listId: string | null,
  target: { id: string; price: number },
): LinePrice {
  const own = prices.get(target.id);
  return {
    unitPrice: own ?? target.price,
    listedPrice: target.price,
    priceListId: own === undefined ? null : listId,
  };
}

/** Bảng giá của đơn cho màn thu ngân: đang áp bảng nào, bảng nào khớp, có phải chọn không. */
export async function orderPriceInfo(orderId: string, now = new Date()) {
  const { lists, choice, ctx, second, cutoff } = await pricingContext(prisma, orderId, now);
  const r = resolvePriceList(lists, ctx, choice);
  const name = (l: PriceListScope) => ({ id: l.id, name: l.name });
  const minutes = minutesToNextChange(lists, ctx.minutes, cutoff);
  return {
    mode: r.mode,
    current: r.current ? name(r.current) : null,
    needsChoice: r.needsChoice,
    lists: lists.map((l) => ({ ...name(l), mismatch: mismatchOf(l, ctx) })),
    // Tới lúc bảng giá có thể đổi theo giờ thì màn hình tải lại đơn
    recheckInMs: minutes === null ? null : minutes * 60_000 - second * 1000 + 500,
  };
}
export type OrderPriceInfo = Awaited<ReturnType<typeof orderPriceInfo>>;
