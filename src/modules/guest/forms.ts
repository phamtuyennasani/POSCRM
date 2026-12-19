import { bookingMessage } from "@/modules/messages/service";
import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, forbidden, ruleViolation } from "@/lib/errors";
import { newToken, hashToken } from "@/modules/auth/session";
import { buyerSchema, type Buyer } from "@/modules/einvoice/buyer";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { checkSlot } from "@/modules/crm/reservations";
import { publish } from "@/modules/realtime/bus";
import { guestBase, verify } from "./catalog";
export async function invoiceLink(branchId: string, orderId: string) {
  const base = guestBase();
  if (!base || !(await prisma.guestPolicy.count({ where: { branchId, invoice: true } })))
    return null;
  const token = newToken();
  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} AND branch_id=${branchId} FOR UPDATE`;
    if (
      !(await tx.order.count({ where: { branchId, id: orderId, status: "OPEN" } })) ||
      (await tx.guestForm.count({
        where: { branchId, orderId, kind: "INVOICE", status: "SUBMITTED" },
      }))
    )
      return null;
    await tx.guestForm.updateMany({
      where: { branchId, orderId, kind: "INVOICE", status: "PENDING" },
      data: { status: "EXPIRED" },
    });
    await tx.guestForm.create({
      data: {
        branchId,
        orderId,
        kind: "INVOICE",
        tokenHash: hashToken(token),
        status: "PENDING",
        expiresAt: new Date(Date.now() + 900000),
      },
    });
    return base + "/khach#hoa-don=" + token;
  });
}
export async function submitBuyer(token: string, buyer: Buyer) {
  const tokenHash = hashToken(token);
  await transaction(async (tx) => {
    const row = await tx.guestForm.findUnique({ where: { tokenHash } });
    if (!row?.orderId || row.kind !== "INVOICE") throw forbidden("Mã hóa đơn không hợp lệ");
    const { branchId, orderId } = row;
    await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} AND branch_id=${branchId} FOR UPDATE`;
    if (
      !(await tx.order.count({ where: { branchId, id: orderId, status: "OPEN" } })) ||
      !(await tx.guestPolicy.count({ where: { branchId, invoice: true } }))
    )
      throw ruleViolation("Hóa đơn không nhận thêm thông tin");
    const { count } = await tx.guestForm.updateMany({
      where: { tokenHash, status: "PENDING", usedAt: null, expiresAt: { gt: new Date() } },
      data: { status: "SUBMITTED", usedAt: new Date(), payload: buyerSchema.parse(buyer) },
    });
    if (!count) throw ruleViolation("Mã đã dùng hoặc hết hạn");
  });
  return { ok: true };
}
export async function buyerForOrder(tx: Tx, branchId: string, orderId: string) {
  const f = await tx.guestForm.findFirst({
    where: { branchId, orderId, kind: "INVOICE", status: "SUBMITTED" },
  });
  if (!f) return null;
  await tx.guestForm.update({ where: { id: f.id }, data: { status: "APPLIED" } });
  return buyerSchema.parse(f.payload);
}
export const reservation = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().regex(/^0\d{9,10}$/),
  guests: z.int().min(1).max(100),
  startAt: z.iso.datetime(),
  note: z.string().trim().max(220).default(""),
});
export async function requestBooking(
  code: string,
  token: string,
  details: z.infer<typeof reservation>,
) {
  const { p, id } = await verify(prisma, code);
  if (!p.booking || id !== "book") throw forbidden();
  const date = new Date(details.startAt);
  if (+date <= Date.now() || +date > Date.now() + 90 * 86400000)
    throw badRequest("Chọn giờ sắp tới trong vòng 90 ngày");
  const hash = hashToken(token);
  await prisma.guestForm.upsert({
    where: { tokenHash: hash },
    create: {
      tokenHash: hash,
      branchId: p.branchId,
      kind: "BOOK",
      payload: details,
      status: "PENDING",
      expiresAt: date,
    },
    update: {},
  });
  return { ok: true };
}
export async function confirmBooking(a: AuditActor, id: string, tableId: string | null) {
  const { branchId } = a;
  const result = await transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM guest_forms WHERE id=${id} AND branch_id=${branchId} FOR UPDATE`;
    const row = await tx.guestForm.findFirst({
      where: { branchId, id, kind: "BOOK", status: "PENDING", expiresAt: { gt: new Date() } },
    });
    if (!row) throw ruleViolation("Yêu cầu đã hết hạn hoặc được xử lý");
    const data = reservation.parse(row.payload);
    let bookingId: string | null = null;
    if (tableId) {
      const slot = await checkSlot(tx, branchId, {
        action: "book",
        ...data,
        tableId,
        duration: 120,
        deposit: 0,
        method: "CASH",
        customerId: "",
        items: [],
      });
      const table = await tx.diningTable.findUniqueOrThrow({ where: { id: tableId } });
      if (table.seats && data.guests > table.seats) throw ruleViolation("Bàn không đủ chỗ");
      const c = await tx.customer.upsert({
        where: { branchId_phone: { branchId, phone: data.phone } },
        create: { branchId, name: data.name, phone: data.phone, createdBy: a.userId },
        update: {},
      });
      if (c.deletedAt) throw ruleViolation("Hồ sơ khách đã xóa, kiểm tra lại số điện thoại");
      const b = await tx.reservation.create({
        data: {
          ...slot,
          branchId,
          customerId: c.id,
          guests: data.guests,
          note: ("Đặt online · " + data.name + " · " + data.note).slice(0, 255),
          createdBy: a.userId!,
        },
      });
      bookingId = b.id;
      await bookingMessage(tx, branchId, b.id, "BOOK");
    }
    await tx.guestForm.update({
      where: { id },
      data: { status: tableId ? "ACCEPTED" : "REJECTED", usedAt: new Date() },
    });
    await writeAudit(tx, a, {
      action: "guest.booking",
      entityType: "guest_form",
      entityId: id,
      after: { bookingId, tableId },
    });
    return { bookingId };
  });
  publish({ type: "tables.changed", branchId, data: { orderId: null } });
  return result;
}
