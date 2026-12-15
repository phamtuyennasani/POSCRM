import "server-only";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { approversFor } from "@/server/auth";
import { getSettings } from "@/modules/settings/settings";
import { listCancelReasons } from "./config";

// Dữ liệu dựng màn thu ngân một lần (1A.5): nhân viên, món tự thêm, lý do hủy, cài đặt, máy in.
export async function getPosSetup(branchId: string) {
  const [staff, defaults, reasons, settings, printers] = await Promise.all([
    approversFor(branchId, P.ORDER),
    prisma.defaultOrderItem.findMany({
      where: { branchId, active: true },
      orderBy: { createdAt: "asc" },
    }),
    listCancelReasons(branchId, true),
    getSettings(branchId),
    prisma.printer.findMany({
      where: { branchId, deletedAt: null, active: true },
      select: { id: true, name: true, lastStatus: true, lastError: true },
    }),
  ]);
  const products = await prisma.product.findMany({
    where: { id: { in: defaults.map((d) => d.productId) }, deletedAt: null, active: true },
    include: { variants: true },
  });
  return {
    staff: staff.map((s) => ({ id: s.userId, name: s.name, roleName: s.roleName })),
    defaultItems: defaults.flatMap((d) => {
      const p = products.find((x) => x.id === d.productId);
      if (!p) return [];
      const v = d.variantId ? p.variants.find((x) => x.id === d.variantId) : null;
      return [
        {
          id: d.id,
          name: v ? `${p.name} (${v.name})` : p.name,
          price: v ? v.price : p.price,
          quantity: Number(d.quantity),
          perGuest: d.perGuest,
          orderTypes: d.orderTypes as string[],
        },
      ];
    }),
    cancelReasons: reasons.map((r) => ({ id: r.id, kind: r.kind, text: r.text })),
    settings: {
      newItemsFirst: settings["order.newItemsFirst"],
      remindMinutes: settings["kitchen.remindMinutes"],
      tableNotice: settings["kitchen.tableNotice"],
      storeName: settings["store.name"],
    },
    printers: printers.map((p) => ({
      id: p.id,
      name: p.name,
      ok: p.lastStatus !== "error",
      error: p.lastError,
    })),
  };
}
export type PosSetup = Awaited<ReturnType<typeof getPosSetup>>;
