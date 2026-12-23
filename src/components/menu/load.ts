import "server-only";
import { prisma } from "@/lib/db";
import { mapLimit } from "@/lib/map-limit";
import { listCategories } from "@/modules/menu/categories";
import { listProducts } from "@/modules/menu/products";

// Dữ liệu chung cho các trang thực đơn ở phần quản lý.
export async function loadMenuAdmin(branchId: string) {
  const [categories, products, stations, modifierGroups, noteGroups] = await Promise.all([
    listCategories(branchId),
    listProducts(branchId, { status: "all" }),
    prisma.station.findMany({
      where: { branchId, deletedAt: null, active: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
    prisma.modifierGroup.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.noteGroup.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  return { categories, products, stations, modifierGroups, noteGroups };
}

/** Thực đơn của từng chi nhánh đang xem, cho trang Món xem gộp. */
export function loadMenus(branchIds: string[]) {
  return mapLimit(branchIds, async (branchId) => ({
    branchId,
    ...(await loadMenuAdmin(branchId)),
  }));
}
