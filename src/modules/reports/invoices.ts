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
  type InvoiceFilter,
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

/** Số đơn đọc chi tiết mỗi lượt khi xuất Excel, để một câu lệnh không quá dài. */
const DETAIL_BATCH = 1000;

/** Phạm vi đọc ở một chi nhánh. `onlyUser`: người chỉ xem "ca của mình" ở nơi đó. */
export interface InvoiceScope {
  branchId: string;
  onlyUser?: string;
}

type Closed = { id: string; branchId: string; status: string; total: number; at: Date };

/** Mọi đơn đã đóng của một chi nhánh khớp bộ lọc: đủ để đếm, cộng tiền và xếp thứ tự. */
async function matching(scope: InvoiceScope, f: InvoiceFilter, from: string, to: string) {
  const { branchId } = scope;
  const { start, end } = await dayRange(branchId, from, to);
  const range = { gte: start, lt: end };

  const and: Prisma.OrderWhereInput[] = [];
  if (scope.onlyUser) {
    and.push({ status: "COMPLETED", shiftId: { in: await ownShiftIds(branchId, scope.onlyUser) } });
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

  const [all, einvoicePending] = await Promise.all([
    prisma.order.findMany({
      where,
      select: {
        id: true,
        status: true,
        total: true,
        completedAt: true,
        cancelledAt: true,
        updatedAt: true,
      },
    }),
    prisma.order.count({
      where: { AND: [where, { status: "COMPLETED", einvoice: { status: "PENDING" } }] },
    }),
  ]);
  const closed: Closed[] = all.map((o) => ({
    id: o.id,
    branchId,
    status: o.status,
    total: o.total,
    at:
      (o.status === "COMPLETED"
        ? o.completedAt
        : o.status === "CANCELLED"
          ? o.cancelledAt
          : null) ?? o.updatedAt,
  }));
  return { closed, einvoicePending };
}

export function listInvoices(
  branchId: string,
  raw: unknown,
  opts: { onlyUser?: string; all?: boolean } = {},
): Promise<InvoiceList> {
  return listInvoicesIn([{ branchId, onlyUser: opts.onlyUser }], raw, { all: opts.all });
}

/**
 * Danh sách hóa đơn của một hoặc nhiều chi nhánh (trang Quản lý xem gộp, quyết định 146). Mỗi nơi lọc theo giờ
 * cắt ngày và phạm vi xem của chính nó rồi mới gộp, nên số tổng luôn bằng tổng từng nơi; lật trang chạy trên
 * danh sách đã gộp. Mỗi dòng ghi chi nhánh của nó.
 */
export async function listInvoicesIn(
  scopes: InvoiceScope[],
  raw: unknown,
  opts: { all?: boolean } = {},
): Promise<InvoiceList> {
  const f = invoiceFilterSchema.parse(raw);
  // Chưa chọn ngày thì lấy ngày bán hàng mới nhất trong các chi nhánh đang xem
  const day = (await Promise.all(scopes.map((s) => today(s.branchId)))).sort().at(-1)!;
  const a = f.from ?? f.to ?? day;
  const b = f.to ?? a;
  const [from, to] = a <= b ? [a, b] : [b, a];

  // Đếm, cộng tiền và xếp thứ tự trên mọi hóa đơn của kỳ; chi tiết chỉ đọc cho các dòng sẽ hiện.
  const parts = await Promise.all(scopes.map((s) => matching(s, f, from, to)));
  const closed = parts
    .flatMap((p) => p.closed)
    .sort((x, y) => y.at.getTime() - x.at.getTime() || y.id.localeCompare(x.id));
  const shown = opts.all ? closed : closed.slice(f.offset, f.offset + f.limit);
  const rows: InvoiceRow[] = [];
  for (let i = 0; i < shown.length; i += DETAIL_BATCH)
    rows.push(...(await invoiceRows(shown.slice(i, i + DETAIL_BATCH))));

  const done = closed.filter((o) => o.status === "COMPLETED");
  return {
    from,
    to,
    today: day,
    rows,
    total: closed.length,
    summary: {
      receipts: done.length,
      revenue: done.reduce((sum, o) => sum + o.total, 0),
      cancelled: closed.filter((o) => o.status === "CANCELLED").length,
      merged: closed.filter((o) => o.status === "MERGED").length,
      einvoicePending: parts.reduce((sum, p) => sum + p.einvoicePending, 0),
    },
  };
}

/** Chi tiết từng dòng, giữ đúng thứ tự đưa vào. `at` là lúc đóng đơn. */
async function invoiceRows(list: Closed[]): Promise<InvoiceRow[]> {
  const branchIds = [...new Set(list.map((o) => o.branchId))];
  const found = await prisma.order.findMany({
    where: { branchId: { in: branchIds }, id: { in: list.map((o) => o.id) } },
    select: {
      id: true,
      branchId: true,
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
      tables: { select: { releasedAt: true, table: { select: { name: true } } } },
      payments: {
        where: { voidedAt: null },
        select: { kind: true, methodName: true, cardType: true, cardLast4: true, createdBy: true },
        orderBy: { createdAt: "asc" },
      },
      einvoice: { select: { status: true } },
    },
  });
  const byId = new Map(found.map((o) => [o.id, o]));
  const orders = list.flatMap(({ id, at }) => {
    const o = byId.get(id);
    return o ? [{ ...o, at }] : [];
  });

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
  // Ngày bán hàng tính theo giờ cắt ngày của chi nhánh có đơn
  const settings = new Map(
    await Promise.all(branchIds.map(async (id) => [id, await getSettings(id)] as const)),
  );

  return orders.map((o) => {
    const { at } = o;
    const s = settings.get(o.branchId)!;
    const sh = shifts.find((x) => x.id === o.shiftId);
    const cashierId = o.payments.at(-1)?.createdBy;
    const staffId = o.staffId ?? o.createdBy;
    const itemDiscount = itemDiscounts.find((d) => d.orderId === o.id)?._sum.discount ?? 0;
    return {
      id: o.id,
      branchId: o.branchId,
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

/**
 * Như closedOrder khi chưa biết đơn của chi nhánh nào (trang Quản lý mở từ báo cáo): chỉ tìm trong các chi
 * nhánh người xem được phép, trả kèm chi nhánh của đơn.
 */
export async function closedOrderIn(branchIds: string[], id: string) {
  const at = await prisma.order.findFirst({
    where: { id, branchId: { in: branchIds } },
    select: { branchId: true },
  });
  const found = at ? await closedOrder(at.branchId, id) : null;
  return found && at ? { ...found, branchId: at.branchId } : null;
}
