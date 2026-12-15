import "server-only";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { priceOrder } from "./pricing";
import { pricingSettings } from "./orders";
import { priceInput } from "./price-input";

// Đọc đơn cho màn thu ngân và ứng dụng phục vụ (1A.5.21): mọi số tiền lấy từ hàm tính tiền.

export async function getOrder(branchId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, branchId },
    include: {
      tables: {
        where: { releasedAt: null },
        include: { table: { include: { area: true } } },
        orderBy: { joinedAt: "asc" },
      },
      items: {
        include: { modifiers: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      },
      discount: true,
      surcharges: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) throw notFound("Không tìm thấy đơn");
  const settings = await pricingSettings(branchId);
  const price = priceOrder(priceInput(order.items, order.discount, order.surcharges, settings));
  const mergedInto = order.mergedIntoId
    ? await prisma.order.findUnique({
        where: { id: order.mergedIntoId },
        select: { id: true, code: true, status: true },
      })
    : null;
  const staffIds = [
    ...new Set(
      [
        order.staffId,
        order.createdBy,
        order.discount?.createdBy,
        order.discount?.approvedBy,
        ...order.items.flatMap((i) => [i.discountBy, i.discountApprovedBy]),
      ].filter((x): x is string => !!x),
    ),
  ];
  const staff = await prisma.user.findMany({
    where: { id: { in: staffIds } },
    select: { id: true, displayName: true },
  });
  const nameOf = (id: string | null | undefined) =>
    id ? (staff.find((s) => s.id === id)?.displayName ?? null) : null;
  const item = (i: (typeof order.items)[number]) => ({
    id: i.id,
    productId: i.productId,
    variantId: i.variantId,
    name: i.name,
    unit: i.unit,
    unitPrice: i.unitPrice,
    quantity: Number(i.quantity),
    byWeight: i.byWeight,
    pendingWeight: i.pendingWeight,
    modifierTotal: i.modifierTotal,
    modifiers: i.modifiers.map((m) => ({
      id: m.id,
      modifierId: m.modifierId,
      group: m.groupName,
      name: m.name,
      price: m.price,
      quantity: m.quantity,
    })),
    // Giảm giá dòng (1B.2.2): số tiền theo hàm tính tiền; % thì kèm mức %
    discount: price.lines.find((l) => l.id === i.id)?.discount ?? 0,
    discountRate: i.discountRate,
    discountReason: i.discountReason,
    discountApprovedBy: nameOf(i.discountApprovedBy),
    originalPrice: i.originalPrice,
    priceReason: i.priceReason,
    amount: price.lines.find((l) => l.id === i.id)?.amount ?? 0,
    taxRateBp: i.taxRateBp,
    note: i.note,
    priority: i.priority,
    takeaway: i.takeaway,
    status: i.status,
    source: i.source,
    sentAt: i.sentAt?.toISOString() ?? null,
    servedQty: Number(i.servedQty),
    returnedQty: Number(i.returnedQty),
    cancelReason: i.cancelReason,
  });
  const parents = order.items.filter((i) => !i.parentId);
  return {
    id: order.id,
    code: order.code,
    type: order.type,
    status: order.status,
    paymentStatus: order.paymentStatus,
    businessDay: order.businessDay,
    guestCount: order.guestCount,
    note: order.note,
    queueNumber: order.queueNumber,
    staff: staff.find((s) => s.id === (order.staffId ?? order.createdBy))?.displayName ?? null,
    tables: order.tables.map((t) => ({
      id: t.table.id,
      name: t.table.name,
      area: t.table.area.name,
    })),
    openedAt: order.openedAt.toISOString(),
    provisionalCount: order.provisionalCount,
    // Đơn đã ghép vào đơn khác (1B.1.3): màn hình báo và mở đơn nhận
    mergedInto,
    version: order.version,
    items: parents.map((p) => ({
      ...item(p),
      children: order.items.filter((c) => c.parentId === p.id).map(item),
    })),
    // Giảm giá cả đơn (1B.2.3) và các khoản thu khác đã áp (1B.2.4)
    discount: order.discount
      ? {
          type: order.discount.type,
          value: order.discount.value,
          reason: order.discount.reason,
          by: nameOf(order.discount.createdBy),
          approvedBy: nameOf(order.discount.approvedBy),
        }
      : null,
    surcharges: order.surcharges.map((s) => ({
      id: s.id,
      surchargeId: s.surchargeId,
      name: s.name,
      type: s.type,
      value: s.value,
      taxRateBp: s.taxRateBp,
      auto: s.auto,
      active: s.active,
      amount: s.active ? (price.surcharges.find((x) => x.id === s.id)?.amount ?? 0) : 0,
    })),
    totals: {
      itemsTotal: price.itemsTotal,
      orderDiscount: price.orderDiscount,
      surcharges: price.surcharges,
      surchargeTotal: price.surchargeTotal,
      taxBuckets: price.taxBuckets,
      taxTotal: price.taxTotal,
      taxAdded: price.taxAdded,
      rounding: price.rounding,
      total: price.total,
      paidTotal: order.paidTotal,
    },
    counts: {
      draft: parents.filter((i) => i.status === "DRAFT").length,
      pendingWeight: parents.filter((i) => i.pendingWeight && i.status !== "CANCELLED").length,
    },
  };
}
export type OrderView = Awaited<ReturnType<typeof getOrder>>;

/** Sơ đồ bàn cho thu ngân (1A.5.3, 1A.5.4): bàn, đơn đang mở trên bàn, đơn mang về. */
export async function getFloor(branchId: string) {
  const [areas, tables, orders] = await Promise.all([
    prisma.area.findMany({
      where: { branchId, active: true, deletedAt: null },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.diningTable.findMany({
      where: { branchId, active: true, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.order.findMany({
      where: { branchId, status: "OPEN" },
      include: {
        // Bàn đầu tiên là bàn chính; các bàn sau hiện "đã gộp" trên sơ đồ (1A.5.4)
        tables: { where: { releasedAt: null }, orderBy: { joinedAt: "asc" } },
        items: {
          where: { parentId: null, status: { not: "CANCELLED" } },
          select: { status: true, pendingWeight: true },
        },
      },
      orderBy: { openedAt: "asc" },
    }),
  ]);
  const summary = (o: (typeof orders)[number]) => ({
    id: o.id,
    code: o.code,
    type: o.type,
    guestCount: o.guestCount,
    openedAt: o.openedAt.toISOString(),
    total: o.total,
    paidTotal: o.paidTotal,
    provisional: o.provisionalCount > 0,
    queueNumber: o.queueNumber,
    tableIds: o.tables.map((t) => t.tableId),
    drafts: o.items.filter((i) => i.status === "DRAFT").length,
    pendingWeight: o.items.some((i) => i.pendingWeight),
    version: o.version,
  });
  const visibleAreas = areas.filter((a) => tables.some((t) => t.areaId === a.id));
  // Bàn xếp theo thứ tự khu vực rồi thứ tự bàn trong khu
  const areaRank = new Map(visibleAreas.map((a, i) => [a.id, i]));
  tables.sort(
    (a, b) =>
      (areaRank.get(a.areaId) ?? 99) - (areaRank.get(b.areaId) ?? 99) || a.sortOrder - b.sortOrder,
  );
  return {
    areas: visibleAreas.map((a) => ({ id: a.id, name: a.name })),
    tables: tables
      .filter((t) => visibleAreas.some((a) => a.id === t.areaId))
      .map((t) => ({
        id: t.id,
        name: t.name,
        areaId: t.areaId,
        seats: t.seats,
        orderIds: orders.filter((o) => o.tables.some((x) => x.tableId === t.id)).map((o) => o.id),
      })),
    orders: orders.map(summary),
  };
}
