import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { lockOrder, notify, recalcOrder } from "@/modules/orders/orders";
import { matchesSearch } from "@/lib/text";

import { customerSchema, normalizePhone } from "./customer-input";
export { customerSchema, normalizePhone } from "./customer-input";
import { profiles } from "@/modules/crm/profiles";
function view(c: { id: string; name: string; phone: string; note: string | null }, visits = 0) {
  return { id: c.id, name: c.name, phone: c.phone, note: c.note, visits };
}

/** Tìm theo một phần số điện thoại (từ 3 số) hoặc theo tên, gõ không dấu vẫn ra. */
export async function searchCustomers(branchId: string, q: string) {
  const digits = q.replace(/\D/g, "");
  const text = q.trim();
  if (digits.length < 3 && text.length < 2) return [];
  const rows = await prisma.customer.findMany({
    where: {
      branchId,
      deletedAt: null,
      ...(digits.length >= 3 ? { phone: { contains: normalizePhone(digits) || digits } } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: digits.length >= 3 ? 20 : 500,
  });
  const hits = digits.length >= 3 ? rows : rows.filter((r) => matchesSearch(r.name, text));
  const top = hits.slice(0, 20);
  const list = await profiles(
    prisma,
    branchId,
    top.map((c) => c.id),
  );
  return list.map((c) => ({ ...view(c, c.visits), points: c.points, tier: c.tier?.name ?? null }));
}

export async function createCustomer(actor: AuditActor, raw: z.input<typeof customerSchema>) {
  const input = customerSchema.parse(raw);
  const existing = await prisma.customer.findUnique({
    where: { branchId_phone: { branchId: actor.branchId, phone: input.phone } },
  });
  if (existing && !existing.deletedAt)
    throw conflict(`Số ${input.phone} đã có: ${existing.name}`, { customer: view(existing) });
  const c = await prisma.$transaction(async (tx) => {
    const row = existing
      ? await tx.customer.update({
          where: { id: existing.id },
          data: { name: input.name, note: input.note || null, deletedAt: null },
        })
      : await tx.customer.create({
          data: {
            branchId: actor.branchId,
            name: input.name,
            phone: input.phone,
            note: input.note || null,
            createdBy: actor.userId,
          },
        });
    await writeAudit(tx, actor, {
      action: "customer.create",
      entityType: "customer",
      entityId: row.id,
      entityLabel: row.name,
      after: { ten: row.name, so_dien_thoai: row.phone },
    });
    return row;
  });
  return view(c);
}

export const orderCustomerSchema = z.object({ customerId: z.string().length(26).nullable() });

/** Gắn hoặc bỏ khách khỏi đơn đang mở. */
export async function setOrderCustomer(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  customerId: string | null,
) {
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const customer = customerId
      ? await tx.customer.findFirst({
          where: { id: customerId, branchId: actor.branchId, deletedAt: null },
        })
      : null;
    if (customerId && !customer) throw notFound("Không tìm thấy khách hàng");
    if (order.customerId === (customer?.id ?? null)) return { version: order.version };
    if (order.paidTotal || (await tx.reservation.findUnique({ where: { orderId } })))
      throw conflict("Không thể đổi khách sau khi thu tiền hoặc nhận bàn đặt");
    const before = order.customerId
      ? await tx.customer.findUnique({ where: { id: order.customerId } })
      : null;
    // Khách vừa gắn lên đầu danh sách tìm. Phải ghi trước khi gắn vào đơn: gắn trước thì hai máy gắn cùng
    // một khách đều giữ khóa đọc dòng khách rồi chờ nhau để ghi, MySQL hủy lệnh của một máy.
    if (customer)
      await tx.customer.update({ where: { id: customer.id }, data: { updatedAt: new Date() } });
    await tx.order.update({ where: { id: orderId }, data: { customerId: customer?.id ?? null } });
    await recalcOrder(tx, orderId);
    await writeAudit(tx, actor, {
      action: "order.customer",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { khach: before ? `${before.name} ${before.phone}` : "Khách lẻ" },
      after: { khach: customer ? `${customer.name} ${customer.phone}` : "Khách lẻ" },
    });
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version);
  return result;
}

export function assertPhoneQuery(q: string) {
  if (q.length > 50) throw badRequest("Từ khóa quá dài");
}
