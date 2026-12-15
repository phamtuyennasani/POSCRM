import "server-only";
import { prisma } from "@/lib/db";

// Trang cài đặt thuế (1B.2.7): số món theo từng nhóm thuế suất, khu vực để chọn khi khai thu khác.
export async function taxSummary(branchId: string) {
  const [rows, areas] = await Promise.all([
    prisma.product.groupBy({
      by: ["taxRate", "alcoholTobacco"],
      where: { branchId, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.area.findMany({
      where: { branchId, deletedAt: null },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, active: true },
    }),
  ]);
  const count = (fn: (r: (typeof rows)[number]) => boolean) =>
    rows.filter(fn).reduce((s, r) => s + r._count._all, 0);
  return {
    counts: {
      DEFAULT: count((r) => !r.alcoholTobacco && r.taxRate === "DEFAULT"),
      ALCOHOL: count((r) => r.alcoholTobacco),
      R10: count((r) => !r.alcoholTobacco && r.taxRate === "R10"),
      R8: count((r) => !r.alcoholTobacco && r.taxRate === "R8"),
      R5: count((r) => !r.alcoholTobacco && r.taxRate === "R5"),
      R0: count((r) => !r.alcoholTobacco && r.taxRate === "R0"),
      EXEMPT: count((r) => !r.alcoholTobacco && r.taxRate === "EXEMPT"),
    },
    areas,
  };
}
