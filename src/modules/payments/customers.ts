import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { lockOrder, notify } from "@/modules/orders/orders";
import { matchesSearch } from "@/lib/text";
import { runIdempotent } from "@/modules/system/idempotency";

// Gắn khách hàng vào đơn (1B.3.8): tìm theo số điện thoại, thêm khách mới ngay tại chỗ.
// GĐ1 chỉ cần tên và số điện thoại; điểm, hạng, lịch sử ăn uống làm ở GĐ3.

/** Số điện thoại chỉ giữ chữ số, đổi đầu +84 thành 0: "+84 903 456 789" → "0903456789". */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("84") && d.length >= 11) d = `0${d.slice(2)}`;
  return d;
}

export const customerSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên khách").max(191),
  phone: z
    .string()
    .transform(normalizePhone)
    .refine((v) => /^0\d{9,10}$/.test(v), "Số điện thoại gồm 10 hoặc 11 chữ số, bắt đầu bằng 0"),
  note: z.string().trim().max(255).optional().nullable(),
});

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
  const counts = await prisma.order.groupBy({
    by: ["customerId"],
    where: { customerId: { in: top.map((c) => c.id) }, status: "COMPLETED" },
    _count: { _all: true },
  });
  return top.map((c) => view(c, counts.find((x) => x.customerId === c.id)?._count._all ?? 0));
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
  const result = await runIdempotent(null, actor.branchId, "order.customer", async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const customer = customerId
      ? await tx.customer.findFirst({
          where: { id: customerId, branchId: actor.branchId, deletedAt: null },
        })
      : null;
    if (customerId && !customer) throw notFound("Không tìm thấy khách hàng");
    if (order.customerId === (customer?.id ?? null)) return { version: order.version };
    const before = order.customerId
      ? await tx.customer.findUnique({ where: { id: order.customerId } })
      : null;
    await tx.order.update({ where: { id: orderId }, data: { customerId: customer?.id ?? null } });
    // Khách vừa gắn lên đầu danh sách tìm
    if (customer)
      await tx.customer.update({ where: { id: customer.id }, data: { updatedAt: new Date() } });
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
