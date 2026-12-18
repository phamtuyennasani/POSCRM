import "server-only";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { Prisma } from "@/generated/prisma/client";
import { businessDay } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { getOrder } from "@/modules/orders/queries";
import { paymentLabel } from "@/modules/payments/labels";
import { shiftName } from "@/modules/shifts/shared";
import { orderRefunds } from "@/modules/refunds/refunds";
import { dayRange, orderLabel, today, userNames } from "./sales";
import {
  EINVOICE_STATUS_LABEL,
  invoiceFilterSchema,
  type InvoiceList,
  type InvoiceRow,
  type InvoiceStatus,
} from "./shared";

// Danh sách hóa đơn (1B.5.1, KE-HOACH 5.8): đơn đã thu đủ (hóa đơn), kèm đơn đã hủy và đơn
// đã ghép để tra cứu. Ngày là ngày bán hàng lúc đóng đơn. Người chỉ xem "ca của mình" chỉ thấy
// hóa đơn thu đủ trong các ca mình mở hoặc kết.

/** Các ca người dùng mở hoặc kết (phạm vi "chỉ ca của mình"). */
export async function ownShiftIds(branchId: string, userId: string) {
  const rows = await prisma.shift.findMany({
    where: { branchId, OR: [{ openedBy: userId }, { closedBy: userId }] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

const MAX_ROWS = 5000;

export async function listInvoices(
  branchId: string,
  raw: unknown,
  opts: { onlyUser?: string; all?: boolean } = {},
): Promise<InvoiceList> {
  const f = invoiceFilterSchema.parse(raw);
  const day = await today(branchId);
  const a = f.from ?? f.to ?? day;
  const b = f.to ?? a;
  const [from, to] = a <= b ? [a, b] : [b, a];
  const { start, end } = await dayRange(branchId, from, to);
  const range = { gte: start, lt: end };

  const and: Prisma.OrderWhereInput[] = [];
  if (opts.onlyUser) {
    and.push({ status: "COMPLETED", shiftId: { in: await ownShiftIds(branchId, opts.onlyUser) } });
  }
  if (f.shiftId) and.push({ shiftId: f.shiftId });
  if (f.tableId) and.push({ tables: { some: { tableId: f.tableId } } });
  if (f.staffId)
    and.push({
      OR: [
        { staffId: f.staffId },
        { createdBy: f.staffId },
        { payments: { some: { createdBy: f.staffId, voidedAt: null } } },
      ],
    });
  if (f.method) and.push({ payments: { some: { kind: f.method, voidedAt: null } } });
  if (f.q) {
    const q = f.q;
    and.push({
      OR: [
        { code: { contains: q } },
        { appOrderCode: { contains: q } },
        { tables: { some: { table: { name: { contains: q } } } } },
        { customer: { OR: [{ name: { contains: q } }, { phone: { contains: q } }] } },
        { einvoice: { buyerCompany: { contains: q } } },
        ...(/^\d+$/.test(q) ? [{ queueNumber: Number(q) }] : []),
      ],
    });
  }
  // Thời điểm đóng đơn: thu đủ, hủy, hoặc ghép (ghép thì lấy lúc sửa cuối)
  const byStatus = (
    [
      { status: "COMPLETED", completedAt: range },
      { status: "CANCELLED", cancelledAt: range },
      { status: "MERGED", updatedAt: range },
    ] satisfies Prisma.OrderWhereInput[]
  ).filter((w) => !f.status || w.status === f.status);
  const where: Prisma.OrderWhereInput = { branchId, OR: byStatus, AND: and };

  const orders = await prisma.order.findMany({
    where,
    select: {
      id: true,
      code: true,
      status: true,
      type: true,
      queueNumber: true,
      channelName: true,
      appOrderCode: true,
      guestCount: true,
      itemsTotal: true,
      orderDiscount: true,
      surchargeTotal: true,
      taxTotal: true,
      taxAdded: true,
      rounding: true,
      total: true,
      staffId: true,
      createdBy: true,
      shiftId: true,
      mergedIntoId: true,
      cancelReason: true,
      completedAt: true,
      cancelledAt: true,
      updatedAt: true,
      tables: { select: { releasedAt: true, table: { select: { name: true } } } },
      payments: {
        where: { voidedAt: null },
        select: { kind: true, methodName: true, cardType: true, cardLast4: true, createdBy: true },
        orderBy: { createdAt: "asc" },
      },
      einvoice: { select: { status: true } },
    },
    take: MAX_ROWS,
  });
  const closedAt = (o: (typeof orders)[number]) =>
    o.status === "COMPLETED"
      ? o.completedAt!
      : o.status === "CANCELLED"
        ? o.cancelledAt!
        : o.updatedAt;
  orders.sort((a, b) => closedAt(b).getTime() - closedAt(a).getTime());

  const itemDiscounts = orders.length
    ? await prisma.orderItem.groupBy({
        by: ["orderId"],
        where: {
          orderId: { in: orders.map((o) => o.id) },
          status: { notIn: ["CANCELLED", "PENDING_CONFIRM"] },
        },
        _sum: { discount: true },
      })
    : [];
  const refunds = orders.length
    ? await prisma.refund.groupBy({
        by: ["orderId"],
        where: { orderId: { in: orders.map((o) => o.id) } },
        _sum: { amount: true },
      })
    : [];
  const merged = await prisma.order.findMany({
    where: { id: { in: orders.flatMap((o) => (o.mergedIntoId ? [o.mergedIntoId] : [])) } },
    select: { id: true, code: true },
  });
  const shifts = await prisma.shift.findMany({
    where: { id: { in: [...new Set(orders.flatMap((o) => (o.shiftId ? [o.shiftId] : [])))] } },
    select: { id: true, dayIndex: true, businessDay: true },
  });
  const who = await userNames(
    orders.flatMap((o) => [o.staffId ?? o.createdBy, o.payments.at(-1)?.createdBy]),
  );
  const s = await getSettings(branchId);

  const rows: InvoiceRow[] = orders.map((o) => {
    const at = closedAt(o);
    const sh = shifts.find((x) => x.id === o.shiftId);
    const cashierId = o.payments.at(-1)?.createdBy;
    const staffId = o.staffId ?? o.createdBy;
    const itemDiscount = itemDiscounts.find((d) => d.orderId === o.id)?._sum.discount ?? 0;
    return {
      id: o.id,
      code: o.code,
      status: o.status as InvoiceStatus,
      businessDay: businessDay(at, s["day.cutoff"], s["day.timezone"]),
      closedAt: at.toISOString(),
      type: o.type,
      label: orderLabel({
        ...o,
        // Bàn của đơn lúc đóng (đơn đã trả bàn khi đóng)
        tables: o.tables.filter(
          (t) => !t.releasedAt || t.releasedAt.getTime() >= at.getTime() - 1000,
        ),
      }),
      guests: o.guestCount,
      cashier: cashierId ? (who.get(cashierId) ?? null) : null,
      staff: staffId ? (who.get(staffId) ?? null) : null,
      methods: [...new Set(o.payments.map((p) => paymentLabel(p)))],
      itemsTotal: o.itemsTotal + itemDiscount,
      discount: o.orderDiscount + itemDiscount,
      surcharge: o.surchargeTotal,
      tax: o.taxTotal,
      rounding: o.rounding,
      total: o.total,
      refunded: refunds.find((r) => r.orderId === o.id)?._sum.amount ?? 0,
      einvoice: o.einvoice ? (EINVOICE_STATUS_LABEL[o.einvoice.status] ?? o.einvoice.status) : null,
      shift: sh ? shiftName(sh.dayIndex, sh.businessDay) : null,
      note:
        o.status === "CANCELLED"
          ? o.cancelReason
          : o.status === "MERGED"
            ? `Ghép vào ${merged.find((m) => m.id === o.mergedIntoId)?.code ?? "đơn khác"}`
            : null,
    };
  });

  const done = rows.filter((r) => r.status === "COMPLETED");
  return {
    from,
    to,
    today: day,
    rows: opts.all ? rows : rows.slice(f.offset, f.offset + f.limit),
    total: rows.length,
    summary: {
      receipts: done.length,
      revenue: done.reduce((a, r) => a + r.total, 0),
      cancelled: rows.filter((r) => r.status === "CANCELLED").length,
      merged: rows.filter((r) => r.status === "MERGED").length,
      einvoicePending: orders.filter(
        (o) => o.status === "COMPLETED" && o.einvoice?.status === "PENDING",
      ).length,
    },
  };
}

/** Chi tiết một hóa đơn: món, các bước tính tiền, khoản thu, ca, người thu, lý do hủy. */
export async function getInvoice(branchId: string, id: string, onlyUser?: string) {
  const row = await prisma.order.findFirst({
    where: { id, branchId },
    select: {
      status: true,
      shiftId: true,
      cancelReason: true,
      cancelledAt: true,
      cancelledBy: true,
      total: true,
    },
  });
  if (!row) throw notFound("Không tìm thấy hóa đơn");
  if (onlyUser) {
    const own = await ownShiftIds(branchId, onlyUser);
    if (row.status !== "COMPLETED" || !row.shiftId || !own.includes(row.shiftId))
      throw notFound("Không tìm thấy hóa đơn");
  }
  const order = await getOrder(branchId, id);
  const shift = row.shiftId
    ? await prisma.shift.findUnique({
        where: { id: row.shiftId },
        select: { dayIndex: true, businessDay: true },
      })
    : null;
  const who = await userNames([row.cancelledBy]);
  const refunds = row.status === "COMPLETED" ? await orderRefunds(branchId, id) : [];
  return {
    order,
    // Phiếu hoàn của hóa đơn (2.2): hóa đơn gốc giữ nguyên, phần hoàn ghi riêng
    refunds,
    refunded: refunds.reduce((s, r) => s + r.amount, 0),
    // Tổng đã lưu lúc đóng đơn (hàm tính tiền ghi vào), dùng để đối chiếu với báo cáo
    savedTotal: row.total,
    shift: shift ? shiftName(shift.dayIndex, shift.businessDay) : null,
    cancel:
      row.status === "CANCELLED"
        ? {
            reason: row.cancelReason,
            at: row.cancelledAt?.toISOString() ?? null,
            by: row.cancelledBy ? (who.get(row.cancelledBy) ?? null) : null,
          }
        : null,
  };
}
export type InvoiceDetail = Awaited<ReturnType<typeof getInvoice>>;

/** Đơn đã đóng để mở thẳng từ báo cáo (2.10): mã và ngày bán hàng lúc đóng. */
export async function closedOrder(branchId: string, id: string) {
  const o = await prisma.order.findFirst({
    where: { id, branchId, status: { in: ["COMPLETED", "CANCELLED"] } },
    select: { id: true, code: true, completedAt: true, cancelledAt: true },
  });
  const at = o?.completedAt ?? o?.cancelledAt;
  if (!o || !at) return null;
  const s = await getSettings(branchId);
  return { id: o.id, code: o.code, day: businessDay(at, s["day.cutoff"], s["day.timezone"]) };
}
