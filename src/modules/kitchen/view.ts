// Cách xem trên màn bếp (2.3.2): lọc và gom món theo bàn, theo ưu tiên, theo món. Hàm thuần, chạy trên
// trình duyệt; có kiểm thử riêng.
import { matchesSearch } from "@/lib/text";
import type { KitchenItem } from "./shared";

export interface KitchenFilter {
  /** Khu của màn này (rỗng là mọi khu) */
  zones: string[];
  /** Khu đang chọn trên đầu màn: "all" là mọi khu của màn */
  zone: string;
  group: string; // "all" hoặc mã nhóm món gốc
  table: string; // "all" hoặc nhãn bàn
  q: string;
}

export function inZone(stationId: string, f: Pick<KitchenFilter, "zones" | "zone">): boolean {
  if (f.zone !== "all") return stationId === f.zone;
  return f.zones.length === 0 || f.zones.includes(stationId);
}

export function passes(i: KitchenItem, f: KitchenFilter): boolean {
  if (!inZone(i.stationId, f)) return false;
  if (f.group !== "all" && i.categoryId !== f.group) return false;
  if (f.table !== "all" && i.where !== f.table) return false;
  return matchesSearch(`${i.name} ${i.where} ${i.parent ?? ""}`, f.q);
}

/** Giây chờ của món: từ lúc gửi bếp tới giờ (theo đồng hồ máy chủ). */
export function waitSeconds(i: Pick<KitchenItem, "sentAt">, nowMs: number): number {
  return Math.max(0, (nowMs - Date.parse(i.sentAt)) / 1000);
}

export interface TableSection {
  key: string; // đơn:lần gửi
  orderCode: string;
  batch: number;
  sentAt: string;
  ticketId: string | null;
  remindedAt: string | null;
  items: KitchenItem[];
}

export interface TableCard {
  key: string;
  where: string;
  orderIds: string[];
  guests: number | null;
  staff: string | null;
  orderClosed: boolean;
  sections: TableSection[];
  /** Giây chờ của món chưa xong lâu nhất */
  oldest: number;
  pendingIds: string[];
}

/**
 * Theo bàn: mỗi bàn một thẻ, chia theo lần gửi; thẻ chỉ hiện khi còn món chưa xong. Chờ lâu lên đầu.
 * Đơn đã thanh toán có thẻ riêng để không lẫn với khách mới ngồi cùng bàn.
 */
export function tableCards(items: KitchenItem[], nowMs: number): TableCard[] {
  const cards = new Map<string, TableCard>();
  for (const i of items) {
    const cardKey = i.orderClosed ? `${i.where}#${i.orderId}` : i.where;
    let c = cards.get(cardKey);
    if (!c) {
      c = {
        key: cardKey,
        where: i.where,
        orderIds: [],
        guests: i.guests,
        staff: i.staff,
        orderClosed: i.orderClosed,
        sections: [],
        oldest: 0,
        pendingIds: [],
      };
      cards.set(cardKey, c);
    }
    if (!c.orderIds.includes(i.orderId)) c.orderIds.push(i.orderId);
    const key = `${i.orderId}:${i.batch}`;
    let s = c.sections.find((x) => x.key === key);
    if (!s) {
      s = {
        key,
        orderCode: i.orderCode,
        batch: i.batch,
        sentAt: i.sentAt,
        ticketId: i.ticketId,
        remindedAt: null,
        items: [],
      };
      c.sections.push(s);
    }
    s.items.push(i);
    if (i.sentAt < s.sentAt) s.sentAt = i.sentAt;
    if (i.pending > 0) {
      c.pendingIds.push(i.id);
      c.oldest = Math.max(c.oldest, waitSeconds(i, nowMs));
      if (i.remindedAt && (!s.remindedAt || i.remindedAt > s.remindedAt))
        s.remindedAt = i.remindedAt;
    }
  }
  const list = [...cards.values()].filter((c) => c.pendingIds.length > 0);
  list.forEach((c) => c.sections.sort((a, b) => a.sentAt.localeCompare(b.sentAt)));
  return list.sort((a, b) => b.oldest - a.oldest);
}

/** Ưu tiên: từng món chưa xong; món thu ngân nhắc lên đầu, rồi món gọi ưu tiên, rồi chờ lâu nhất. */
export function priorityRows(items: KitchenItem[], useRemind: boolean): KitchenItem[] {
  return items
    .filter((i) => i.pending > 0)
    .sort((a, b) => {
      if (useRemind && !!a.remindedAt !== !!b.remindedAt) return a.remindedAt ? -1 : 1;
      if (a.priority !== b.priority) return a.priority ? -1 : 1;
      return a.sentAt.localeCompare(b.sentAt);
    });
}

export interface ItemGroup {
  key: string;
  name: string;
  /** Tổng số phần còn làm; món theo cân đếm mỗi dòng một phần */
  total: number;
  /** Các nơi gọi, cũ nhất trước */
  sources: KitchenItem[];
}

/** Gộp theo món: cùng tên món (và đơn vị) gộp một dòng, kèm từng bàn bao nhiêu. */
export function itemGroups(items: KitchenItem[]): ItemGroup[] {
  const map = new Map<string, ItemGroup>();
  for (const i of items) {
    if (i.pending <= 0) continue;
    const key = `${i.name}|${i.unit}|${i.byWeight ? "kg" : ""}`;
    let g = map.get(key);
    if (!g) {
      g = { key, name: i.name, total: 0, sources: [] };
      map.set(key, g);
    }
    g.total += i.byWeight ? 1 : i.pending;
    g.sources.push(i);
  }
  const list = [...map.values()];
  list.forEach((g) => g.sources.sort((a, b) => a.sentAt.localeCompare(b.sentAt)));
  // Món nhiều phần nhất lên đầu; bằng nhau thì món có nơi chờ lâu nhất
  return list.sort(
    (a, b) => b.total - a.total || a.sources[0].sentAt.localeCompare(b.sources[0].sentAt),
  );
}

export interface ReadyGroup {
  where: string;
  items: KitchenItem[];
  /** Lúc xong gần nhất */
  readyAt: string | null;
}

/** Cột "Chờ mang ra": gom theo bàn, bàn chờ lâu nhất lên đầu. */
export function readyGroups(items: KitchenItem[]): ReadyGroup[] {
  const map = new Map<string, ReadyGroup>();
  for (const i of items) {
    if (i.toServe <= 0) continue;
    let g = map.get(i.where);
    if (!g) {
      g = { where: i.where, items: [], readyAt: null };
      map.set(i.where, g);
    }
    g.items.push(i);
    if (i.readyAt && (!g.readyAt || i.readyAt > g.readyAt)) g.readyAt = i.readyAt;
  }
  const first = (g: ReadyGroup) =>
    g.items.reduce((m, i) => (i.readyAt && i.readyAt < m ? i.readyAt : m), "9999");
  return [...map.values()].sort((a, b) => first(a).localeCompare(first(b)));
}
