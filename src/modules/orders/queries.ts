import { activePaymentRequest, requestView } from "@/modules/payments/request-state";
import { depositRelations, depositSummary } from "@/modules/payments/deposit";
import { todayRates } from "@/modules/extensions/exchange";
import { printedNames } from "@/modules/extensions/translations";
import type { Timer, Span, Buffet } from "@/modules/extensions/time";
import "server-only";
import { member } from "@/modules/crm/profiles";
import type { Benefits } from "@/modules/crm/discounts";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { priceOrder } from "./pricing";
import { pricingSettings } from "./orders";
import { legacyPricing, priceInput, type PricingSnapshot } from "./price-input";
import { paymentLabel } from "@/modules/payments/labels";
import { toMilli } from "@/lib/quantity";
import { readyOf } from "@/modules/kitchen/progress";
import { serviceLines } from "@/modules/kitchen/direct";

// Đọc đơn cho màn thu ngân và ứng dụng phục vụ (1A.5.21): mọi số tiền lấy từ hàm tính tiền.

export async function getOrder(branchId: string, orderId: string, viewerId?: string | null) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, branchId },
    include: {
      tables: {
        include: { table: { include: { area: true } } },
        orderBy: { joinedAt: "asc" },
      },
      items: {
        include: {
          modifiers: true,
          timeSession: true,
          buffetTicket: { include: { _count: { select: { rounds: true } } } },
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      },
      discount: true,
      surcharges: { orderBy: { createdAt: "asc" } },
      payments: { where: { voidedAt: null }, orderBy: { createdAt: "asc" } },
      customer: true,
      reservation: { include: { deposits: true } },
      paymentRequests: activePaymentRequest,
      einvoice: true,
    },
  });
  if (!order) throw notFound("Không tìm thấy đơn");
  // Bàn của đơn: đơn đang mở lấy bàn chưa trả; đơn đã đóng lấy các bàn trả cùng lúc đóng đơn,
  // để hóa đơn in sau khi thu đủ và màn "Đã thu đủ" vẫn ghi đúng "Bàn 2"
  const closedAt = (order.completedAt ?? order.cancelledAt)?.getTime();
  const tables = order.tables.filter((t) =>
    order.status === "OPEN" || closedAt == null
      ? !t.releasedAt
      : t.releasedAt?.getTime() === closedAt,
  );
  // Đơn mở vẫn thu theo số đang lưu cho tới khi sửa món, phí hoặc giảm giá.
  // Đơn hủy, đã ghép không còn các dòng tính tiền như lần chốt gần nhất.
  let snapshot: PricingSnapshot;
  if (order.status === "COMPLETED" || (order.status === "OPEN" && order.items.length > 0)) {
    snapshot = (order.pricingSnapshot as unknown as PricingSnapshot | null) ?? legacyPricing(order);
  } else {
    const settings = await pricingSettings(branchId, order);
    snapshot = {
      tax: { method: settings.taxMethod, pricesIncludeTax: settings.pricesIncludeTax },
      price: priceOrder(priceInput(order.items, order.discount, order.surcharges, settings)),
    };
  }
  const { price, tax } = snapshot;
  const c =
    order.customer && order.status === "OPEN"
      ? await member(prisma, branchId, order.customer.id)
      : null;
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
        ...order.payments.map((p) => p.createdBy),
      ].filter((x): x is string => !!x),
    ),
  ];
  const staff = await prisma.user.findMany({
    where: { id: { in: staffIds } },
    select: { id: true, displayName: true },
  });
  const nameOf = (id: string | null | undefined) =>
    id ? (staff.find((s) => s.id === id)?.displayName ?? null) : null;
  // Món tính theo bảng giá nào (2.6.4); bảng đã xóa vẫn hiện tên
  const listIds = [...new Set(order.items.flatMap((i) => i.priceListId ?? []))];
  const lists = listIds.length
    ? await prisma.priceList.findMany({
        where: { id: { in: listIds } },
        select: { id: true, name: true },
      })
    : [];
  const [subtitle, lines] = await Promise.all([
    printedNames(branchId, order.items),
    serviceLines(prisma, branchId, order.items, order.status === "OPEN"),
  ]);
  const item = (i: (typeof lines)[number]) => ({
    directServe: i.directServe,
    manualServe: i.manualServe,
    timer: i.timeSession
      ? {
          policy: i.timeSession.policy as unknown as Timer,
          spans: i.timeSession.spans as unknown as Span[],
          running: i.timeSession.running,
        }
      : null,
    buffet: i.buffetTicket
      ? {
          expiresAt: i.buffetTicket.expiresAt.toISOString(),
          limits: (i.buffetTicket.policy as unknown as Buffet).limits,
          rounds: i.buffetTicket._count.rounds,
        }
      : null,
    id: i.id,
    productId: i.productId,
    soldOut: !!i.productId && soldOut.has(i.productId),
    variantId: i.variantId,
    name: i.name,
    subtitle: subtitle(i),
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
    priceList: lists.find((l) => l.id === i.priceListId) ?? null,
    listedPrice: i.listedPrice,
    amount: price.lines.find((l) => l.id === i.id)?.amount ?? 0,
    taxRateBp: i.taxRateBp,
    note: i.note,
    priority: i.priority,
    takeaway: i.takeaway,
    status: i.status,
    source: i.source,
    sentAt: i.sentAt?.toISOString() ?? null,
    servedQty: Number(i.servedQty),
    // Số phần bếp đã xong (2.3.3): thu ngân thấy "Đang làm · xong 1/2"
    readyQty:
      readyOf({
        status: i.status,
        quantity: toMilli(i.quantity),
        readyQty: toMilli(i.readyQty),
        servedQty: toMilli(i.servedQty),
      }) / 1000,
    returnedQty: Number(i.returnedQty),
    cancelReason: i.cancelReason,
  });
  const soldOut = new Set(
    order.status === "OPEN" && lines.length
      ? (
          await prisma.product.findMany({
            where: {
              branchId,
              id: { in: lines.flatMap((i) => i.productId ?? []) },
              soldOutUntil: { gt: new Date() },
            },
            select: { id: true },
          })
        ).map((p) => p.id)
      : [],
  );
  const parents = lines.filter((i) => !i.parentId);
  const total = order.status === "COMPLETED" ? order.total : price.total;
  const depositInfo = depositSummary({ ...order, total });
  return {
    id: order.id,
    code: order.code,
    type: order.type,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentRequest: requestView(order.paymentRequests[0], viewerId),
    exchange: order.status === "OPEN" ? await todayRates(branchId) : [],
    businessDay: order.businessDay,
    guestCount: order.guestCount,
    note: order.note,
    queueNumber: order.queueNumber,
    // Đơn từ app giao đồ ăn (2.7.1)
    channelId: order.channelId,
    channelName: order.channelName,
    appOrderCode: order.appOrderCode,
    staff: staff.find((s) => s.id === (order.staffId ?? order.createdBy))?.displayName ?? null,
    tables: tables.map((t) => ({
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
      children: lines.filter((c) => c.parentId === p.id).map(item),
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
    // Thu tiền (1B.3): các khoản đã thu, khách hàng gắn vào đơn, thông tin hóa đơn công ty
    payments: order.payments.map((p) => ({
      id: p.id,
      kind: p.kind,
      label: paymentLabel(p),
      amount: p.amount,
      received: p.received,
      change: p.change,
      reference: p.reference,
      splitIndex: p.splitIndex,
      splitCount: p.splitCount,
      by: nameOf(p.createdBy),
      at: p.createdAt.toISOString(),
    })),
    benefits: order.benefits as unknown as Benefits | null,
    reservationId: order.reservation?.id ?? null,
    deposit: depositInfo.pending,
    depositInfo,
    customer: order.customer
      ? {
          id: order.customer.id,
          name: order.customer.name,
          phone: order.customer.phone,
          points: c?.points ?? 0,
          tier: c?.tier?.name ?? null,
          note: c?.note ?? null,
          company: c?.company ?? "",
          address: c?.address ?? "",
          email: c?.email ?? "",
          taxCode: c?.taxCode ?? "",
        }
      : null,
    invoice: order.einvoice
      ? {
          status: order.einvoice.status,
          taxCode: order.einvoice.buyerTaxCode,
          company: order.einvoice.buyerCompany,
        }
      : null,
    completedAt: order.completedAt?.toISOString() ?? null,
    totals: {
      tax,
      itemsTotal: price.itemsTotal,
      orderDiscount: price.orderDiscount,
      discountShares: price.discountShares,
      surcharges: price.surcharges,
      surchargeTotal: price.surchargeTotal,
      taxBuckets: price.taxBuckets,
      taxTotal: price.taxTotal,
      taxAdded: price.taxAdded,
      rounding: price.rounding,
      total,
      paidTotal: order.paidTotal,
    },
    counts: {
      draft: parents.filter((i) => i.status === "DRAFT").length,
      pendingWeight: parents.filter((i) => i.pendingWeight && i.status !== "CANCELLED").length,
    },
  };
}
export type OrderView = Awaited<ReturnType<typeof getOrder>> & {
  buyerDraft?: import("@/modules/einvoice/buyer").Buyer | null;
};

/** Sơ đồ bàn cho thu ngân (1A.5.3, 1A.5.4): bàn, đơn đang mở trên bàn, đơn mang về. */
export async function getFloor(branchId: string, viewerId?: string | null) {
  const [areas, tables, orders, bookings, waiting] = await Promise.all([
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
        ...depositRelations,
        paymentRequests: activePaymentRequest,
        // Bàn đầu tiên là bàn chính; các bàn sau hiện "đã gộp" trên sơ đồ (1A.5.4)
        tables: { where: { releasedAt: null }, orderBy: { joinedAt: "asc" } },
        items: {
          where: { parentId: null, status: { not: "CANCELLED" } },
          select: { status: true, pendingWeight: true },
        },
      },
      orderBy: { openedAt: "asc" },
    }),
    prisma.reservation.findMany({
      where: { branchId, status: "BOOKED", startAt: { lte: new Date(Date.now() + 86400000) } },
      select: { startAt: true, tableId: true, guests: true },
      orderBy: { startAt: "asc" },
    }),
    prisma.qrOrderRequest.findMany({
      where: { branchId, status: "PENDING", kind: "ORDER", expiresAt: { gt: new Date() } },
      select: { tableId: true, orderId: true, lines: true },
    }),
  ]);
  const pending = (tableIds: string[], id?: string) =>
    waiting
      .filter((r) => tableIds.includes(r.tableId) && (!id || !r.orderId || r.orderId === id))
      .reduce((n, r) => n + (Array.isArray(r.lines) ? r.lines.length : 0), 0);
  const summary = (o: (typeof orders)[number]) => ({
    id: o.id,
    paymentRequest: requestView(o.paymentRequests[0], viewerId),
    ...(viewerId ? { mine: (o.staffId ?? o.createdBy) === viewerId } : {}),
    code: o.code,
    type: o.type,
    guestCount: o.guestCount,
    openedAt: o.openedAt.toISOString(),
    total: o.total,
    paidTotal: o.paidTotal,
    amountDue: depositSummary(o).due,
    provisional: o.provisionalCount > 0,
    queueNumber: o.queueNumber,
    channelName: o.channelName,
    appOrderCode: o.appOrderCode,
    tableIds: o.tables.map((t) => t.tableId),
    qrPending: pending(
      o.tables.map((t) => t.tableId),
      o.id,
    ),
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
    bookings: bookings.map((b) => ({ ...b, startAt: b.startAt.toISOString() })),
    areas: visibleAreas.map((a) => ({ id: a.id, name: a.name })),
    tables: tables
      .filter((t) => visibleAreas.some((a) => a.id === t.areaId))
      .map((t) => ({
        id: t.id,
        name: t.name,
        areaId: t.areaId,
        seats: t.seats,
        qrPending: pending([t.id]),
        orderIds: orders.filter((o) => o.tables.some((x) => x.tableId === t.id)).map((o) => o.id),
      })),
    orders: orders.map(summary),
  };
}
