import { dictionary } from "@/modules/extensions/translations";
import "server-only";
import { prisma } from "@/lib/db";
import { searchKey } from "@/lib/text";
import { displayText } from "@/lib/display-text";
import { getSetting } from "@/modules/settings/settings";
import { activeListPrices } from "@/modules/price-lists/price-lists";

// Thực đơn cho màn gọi món (thu ngân, ứng dụng phục vụ GĐ7): chỉ món đang bán, đã tính sẵn
// khu chế biến, nhóm lựa chọn, ghi chú mẫu áp cho từng món (gồm cả phần gắn theo nhóm món).

export interface CatalogModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  allowQuantity: boolean;
  modifiers: { id: string; name: string; price: number }[];
}

export interface CatalogComboGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  items: {
    productId: string;
    variantId: string | null;
    extraPrice: number;
    name: string;
    stationId: string | null;
    soldOut: boolean;
  }[];
}

export interface CatalogProduct {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  kind: "NORMAL" | "COMBO" | "TIMED" | "BUFFET_TICKET";
  unit: string;
  price: number;
  byWeight: boolean;
  taxRate: string;
  alcoholTobacco: boolean;
  stationId: string | null;
  soldOut: boolean;
  soldOutUntil: string | null; // hết đến lúc nào (tự mở lại)
  popularity: number; // số phần bán 14 ngày gần nhất, để xếp "hay bán"
  barcode: string | null;
  searchKey: string;
  hasImage: boolean;
  variants: { id: string; name: string; code: string | null; price: number }[];
  modifierGroupIds: string[];
  noteGroupIds: string[];
  combo: {
    items: {
      productId: string;
      variantId: string | null;
      quantity: number;
      name: string;
      stationId: string | null;
    }[];
    groups: CatalogComboGroup[];
  } | null;
}

export interface Catalog {
  categories: { id: string; name: string; parentId: string | null; sortOrder: number }[];
  products: CatalogProduct[];
  modifierGroups: CatalogModifierGroup[];
  noteGroups: { id: string; name: string; notes: string[] }[];
  stations: { id: string; name: string }[];
  // Giá riêng của các bảng giá đang dùng (2.6.4), theo mã cỡ món hoặc mã món không có cỡ
  priceLists: { id: string; name: string; prices: Record<string, number> }[];
  // App giao đồ ăn đang dùng, để nhập đơn từ app (2.7.1)
  apps: { id: string; name: string }[];
}

export async function getCatalog(branchId: string, lang = "vi"): Promise<Catalog> {
  const now = new Date();
  const since = new Date(now.getTime() - 14 * 24 * 3600_000);
  const localized = lang === "vi" ? {} : await dictionary(branchId, undefined, lang);
  const translated = (r: { id: string; name: string }) =>
    displayText({ ...r, translations: localized[r.id] }, "name", lang);
  const [
    categories,
    products,
    modifierGroups,
    noteGroups,
    stations,
    sales,
    splitCombo,
    priceLists,
    apps,
  ] = await Promise.all([
    prisma.category.findMany({
      where: { branchId, deletedAt: null, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { modifierLinks: { orderBy: { sortOrder: "asc" } }, noteLinks: true },
    }),
    prisma.product.findMany({
      where: {
        branchId,
        deletedAt: null,
        active: true,
        kind: { in: ["NORMAL", "COMBO", "TIMED", "BUFFET_TICKET"] },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        variants: { where: { deletedAt: null, active: true }, orderBy: { sortOrder: "asc" } },
        modifierLinks: { orderBy: { sortOrder: "asc" } },
        noteLinks: true,
        comboItems: { orderBy: { sortOrder: "asc" } },
        comboGroups: {
          orderBy: { sortOrder: "asc" },
          include: { items: { orderBy: { sortOrder: "asc" } } },
        },
        _count: { select: { images: true } },
      },
    }),
    prisma.modifierGroup.findMany({
      where: { branchId, deletedAt: null, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        modifiers: { where: { deletedAt: null, active: true }, orderBy: { sortOrder: "asc" } },
      },
    }),
    prisma.noteGroup.findMany({
      where: { branchId, deletedAt: null, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { notes: { orderBy: { sortOrder: "asc" } } },
    }),
    prisma.station.findMany({
      where: { branchId, deletedAt: null, active: true },
      orderBy: { sortOrder: "asc" },
    }),
    // Món hay bán: đếm số dòng đã gọi 14 ngày gần nhất (không tính món hủy, dòng con combo)
    prisma.orderItem.groupBy({
      by: ["productId"],
      where: {
        order: { branchId },
        createdAt: { gte: since },
        parentId: null,
        status: { not: "CANCELLED" },
        productId: { not: null },
      },
      _count: { _all: true },
    }),
    getSetting(branchId, "kitchen.splitCombo"),
    activeListPrices(branchId),
    prisma.salesChannel.findMany({
      where: { branchId, kind: "APP", active: true, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  const popularity = new Map(sales.map((r) => [r.productId, r._count._all]));

  // Nhóm món đang ngừng thì món bên trong cũng ẩn ở thu ngân.
  const activeCats = new Map(categories.map((c) => [c.id, c]));
  const visible = (catId: string): boolean => {
    let cur: string | null = catId;
    while (cur) {
      const c = activeCats.get(cur);
      if (!c) return false;
      cur = c.parentId;
    }
    return true;
  };
  const chain = (catId: string) => {
    const out: typeof categories = [];
    let cur: string | null = catId;
    while (cur) {
      const c = activeCats.get(cur);
      if (!c) break;
      out.push(c);
      cur = c.parentId;
    }
    return out;
  };
  const allNoteGroups = noteGroups.filter((g) => g.allProducts).map((g) => g.id);
  const activeModGroups = new Set(modifierGroups.map((g) => g.id));
  const activeNoteGroups = new Set(noteGroups.map((g) => g.id));
  const names = new Map(products.map((p) => [p.id, p.name]));
  const variantNames = new Map(
    products.flatMap((p) => p.variants.map((v) => [v.id, v.name] as const)),
  );
  const byId = new Map(products.map((p) => [p.id, p]));
  const stationOf = (productId: string) => {
    const p = byId.get(productId);
    if (!p) return null;
    return p.stationId ?? chain(p.categoryId).find((c) => c.stationId)?.stationId ?? null;
  };
  const soldOutOf = (productId: string) => {
    const p = byId.get(productId);
    return !p || (!!p.soldOutUntil && p.soldOutUntil > now);
  };
  const label = (productId: string, variantId: string | null) =>
    `${names.get(productId) ?? "Món đã ngừng"}${variantId && variantNames.get(variantId) ? ` (${variantNames.get(variantId)})` : ""}`;

  const list: CatalogProduct[] = products
    .filter((p) => visible(p.categoryId))
    .map((p) => {
      const cats = chain(p.categoryId);
      const stationId = p.stationId ?? cats.find((c) => c.stationId)?.stationId ?? null;
      // Món trong combo về khu của từng món, hoặc cả combo về khu của combo (1A.3.3)
      const childStation = (productId: string) =>
        splitCombo ? stationOf(productId) : (stationId ?? stationOf(productId));
      const modIds = [
        ...p.modifierLinks.map((l) => l.groupId),
        ...cats.flatMap((c) => c.modifierLinks.map((l) => l.groupId)),
      ].filter((g, i, arr) => activeModGroups.has(g) && arr.indexOf(g) === i);
      const noteIds = [
        ...p.noteLinks.map((l) => l.groupId),
        ...cats.flatMap((c) => c.noteLinks.map((l) => l.groupId)),
        ...allNoteGroups,
      ].filter((g, i, arr) => activeNoteGroups.has(g) && arr.indexOf(g) === i);
      const name = translated(p);
      return {
        id: p.id,
        code: p.code,
        name,
        categoryId: p.categoryId,
        kind: p.kind as "NORMAL" | "COMBO" | "TIMED" | "BUFFET_TICKET",
        unit: p.unit,
        price: p.price,
        byWeight: p.byWeight,
        taxRate: p.taxRate,
        alcoholTobacco: p.alcoholTobacco,
        stationId,
        soldOut: !!p.soldOutUntil && p.soldOutUntil > now,
        soldOutUntil: p.soldOutUntil && p.soldOutUntil > now ? p.soldOutUntil.toISOString() : null,
        popularity: popularity.get(p.id) ?? 0,
        barcode: p.barcode,
        searchKey: searchKey(`${name} ${p.code}`),
        hasImage: p._count.images > 0,
        variants: p.variants.map((v) => ({
          id: v.id,
          name: translated(v),
          code: v.code,
          price: v.price,
        })),
        modifierGroupIds: p.serviceConfig ? [] : modIds,
        noteGroupIds: noteIds,
        combo:
          p.kind === "COMBO"
            ? {
                items: p.comboItems.map((c) => ({
                  productId: c.productId,
                  variantId: c.variantId,
                  quantity: Number(c.quantity),
                  name: label(c.productId, c.variantId),
                  stationId: childStation(c.productId),
                })),
                groups: p.comboGroups.map((g) => ({
                  id: g.id,
                  name: translated(g),
                  minSelect: g.minSelect,
                  maxSelect: g.maxSelect,
                  items: g.items.map((i) => ({
                    productId: i.productId,
                    variantId: i.variantId,
                    extraPrice: i.extraPrice,
                    name: label(i.productId, i.variantId),
                    stationId: childStation(i.productId),
                    soldOut: soldOutOf(i.productId),
                  })),
                })),
              }
            : null,
      };
    });

  return {
    categories: categories
      .filter((c) => visible(c.id))
      .map((c) => ({
        id: c.id,
        name: translated(c),
        parentId: c.parentId,
        sortOrder: c.sortOrder,
      })),
    products: list,
    modifierGroups: modifierGroups.map((g) => ({
      id: g.id,
      name: translated(g),
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      allowQuantity: g.allowQuantity,
      modifiers: g.modifiers.map((m) => ({ id: m.id, name: translated(m), price: m.price })),
    })),
    noteGroups: noteGroups.map((g) => ({
      id: g.id,
      name: translated(g),
      notes: g.notes.map((n) => translated({ id: n.id, name: n.text })),
    })),
    stations: stations.map((s) => ({ id: s.id, name: s.name })),
    priceLists,
    apps,
  };
}
