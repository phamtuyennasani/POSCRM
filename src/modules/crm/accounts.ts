import { automatic, header } from "@/modules/inventory/ledger";
import "server-only";
import { METHOD_KIND_LABEL } from "@/modules/reports/shared";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { badRequest, ruleViolation } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { requireShift } from "@/modules/shifts/lock";
import { formatDocCode, nextSequence } from "@/modules/sequences/sequences";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import type { Order, Payment } from "@/generated/prisma/client";
import { lockCustomer, member, policy, id, money } from "./profiles";

export const adjustSchema = z.object({
  kind: z.enum(["POINTS", "DEBT"]),
  customerId: id,
  amount: z
    .number()
    .int()
    .min(-2e9)
    .max(2e9)
    .refine((v) => v !== 0),
  reason: z.string().trim().min(1, "Cần ghi lý do").max(255),
});
export const cashSchema = z.object({
  kind: z.enum(["SELL", "TOPUP", "REPAY"]),
  customerId: id,
  amount: money.min(1),
  code: z.string().trim().toUpperCase().max(50).default(""),
});
export const tenderSchema = z.object({
  kind: z.enum(["POINTS", "PREPAID", "DEBT", "DEPOSIT"]),
  cardId: id.optional(),
});
type Tender = z.infer<typeof tenderSchema>;

export async function voucher(
  tx: Tx,
  actor: AuditActor,
  shiftId: string,
  category: string,
  amount: number,
  person: string,
) {
  const kind = amount > 0 ? "IN" : "OUT",
    prefix = amount > 0 ? "PT" : "PC";
  const { branchId } = actor;
  const s = await getSettings(branchId);
  const code = formatDocCode(prefix, await nextSequence(branchId, prefix, "", tx));
  const row = await tx.cashTransaction.create({
    data: {
      branchId,
      shiftId,
      code,
      kind,
      category,
      amount: Math.abs(amount),
      person,
      businessDay: businessDay(new Date(), s["day.cutoff"], s["day.timezone"]),
      createdBy: actor.userId!,
    },
  });
  const accountId = await automatic(
    tx,
    header(actor, row.businessDay),
    "CASH",
    amount,
    "SHIFT",
    row.id,
    row.category,
  );
  if (accountId) await tx.cashTransaction.update({ where: { id: row.id }, data: { accountId } });
  return row;
}
export async function accountInfo(branchId: string, customerId: string) {
  const c = await member(prisma, branchId, customerId);
  const [p, cards] = await Promise.all([
    policy(prisma, branchId),
    prisma.prepaidCard.findMany({
      where: c.walletId
        ? { customer: { walletId: c.walletId, deletedAt: null } }
        : { branchId, customerId },
      include: { movements: { select: { amount: true } } },
    }),
  ]);
  return {
    name: c.name,
    points: c.points,
    debt: c.debt,
    limit: p.debtEnabled ? c.debtLimit : 0,
    tier: c.tier,
    policy: p,
    cards: cards.map((card) => ({
      id: card.id,
      code: card.code,
      balance: card.movements.reduce((s, m) => s + m.amount, 0),
    })),
  };
}
export function adjust(actor: AuditActor, input: z.infer<typeof adjustSchema>, key: string | null) {
  return runIdempotent(key, actor, "crm.adjust", input, async (tx) => {
    const { branchId } = actor,
      { customerId, amount, reason, kind } = input;
    await lockCustomer(tx, branchId, customerId);
    const c = await member(tx, branchId, customerId);
    const data = { branchId, customerId, amount, kind: "ADJUST", reason, createdBy: actor.userId! };
    if (kind === "POINTS") {
      if (c.points + amount < 0) throw ruleViolation("Không đủ điểm để trừ");
      await tx.pointTransaction.create({ data });
    } else {
      if (c.debt + amount < 0 || (amount > 0 && c.debt + amount > c.debtLimit))
        throw ruleViolation("Vượt hạn mức hoặc số nợ hiện có");
      await tx.customerDebt.create({ data });
    }
    await writeAudit(tx, actor, {
      action: "crm.adjust",
      entityType: "customer",
      entityId: customerId,
      entityLabel: c.name,
      after: { kind, amount },
      reason,
      sensitive: true,
    });
    return { ok: true };
  });
}
export function cashMovement(
  actor: AuditActor,
  input: z.infer<typeof cashSchema>,
  key: string | null,
) {
  return runIdempotent(key, actor, "crm.cash", input, async (tx) => {
    const { branchId } = actor,
      { customerId, kind, amount, code } = input;
    const shift = await requireShift(tx, branchId);
    await lockCustomer(tx, branchId, customerId);
    const c = await member(tx, branchId, customerId);
    const reason = {
      SELL: "Bán thẻ trả trước",
      TOPUP: "Nạp thẻ trả trước",
      REPAY: "Thu nợ khách hàng",
    }[kind];
    if (kind === "REPAY" && amount > c.debt) throw ruleViolation("Thu vượt số nợ hiện có");
    const row = await voucher(tx, actor, shift.id, reason, amount, c.name);
    const data = {
      branchId,
      customerId,
      amount,
      kind,
      reason,
      createdBy: actor.userId!,
      voucherId: row.id,
    };
    if (kind === "REPAY") await tx.customerDebt.create({ data: { ...data, amount: -amount } });
    else {
      if (!code) throw badRequest("Nhập mã thẻ");
      const matches = await tx.prepaidCard.findMany({
        where: {
          code,
          OR: [
            { branchId },
            ...(c.walletId ? [{ customer: { walletId: c.walletId, deletedAt: null } }] : []),
          ],
        },
        include: { customer: { select: { walletId: true } } },
      });
      if (matches.length > 1) throw badRequest("Mã thẻ trùng giữa các chi nhánh");
      const before = matches[0];
      if (kind === "SELL" && before) throw badRequest("Mã thẻ đã có");
      if (
        kind === "TOPUP" &&
        before?.customerId !== customerId &&
        !(c.walletId && before?.customer.walletId === c.walletId)
      )
        throw badRequest("Không tìm thấy thẻ của khách");
      const card =
        before ?? (await tx.prepaidCard.create({ data: { branchId, customerId, code } }));
      await tx.prepaidTransaction.create({ data: { ...data, cardId: card.id } });
    }
    await writeAudit(tx, actor, {
      action: "crm.cash",
      entityType: "customer",
      entityId: customerId,
      entityLabel: c.name,
      after: { kind, amount, code, voucher: row.code },
    });
    return { code: row.code, voucherId: row.id };
  });
}
export async function tenderMethod(tx: Tx, order: Order, input: Tender) {
  if (!order.customerId || order.appOrderCode)
    throw ruleViolation("Cần gắn khách vào đơn tại quán hoặc mang về");
  const { kind } = input,
    branchId = order.branchId;
  return tx.paymentMethod.upsert({
    where: { branchId_kind: { branchId, kind } },
    update: {},
    create: { branchId, kind, name: METHOD_KIND_LABEL[kind], active: false },
  });
}
// Cùng một khóa khách cho mọi biến động, kể cả khi hai máy thu trên hai đơn khác nhau.
export async function applyTender(
  tx: Tx,
  actor: AuditActor,
  order: Order,
  payment: Payment,
  input: Tender,
) {
  const { branchId } = actor,
    customerId = order.customerId!;
  await lockCustomer(tx, branchId, customerId);
  const c = await member(tx, branchId, customerId);
  const p = await policy(tx, branchId);
  const amount = payment.amount;
  const data = {
    branchId,
    customerId,
    orderId: order.id,
    paymentId: payment.id,
    kind: "PAY",
    reason: "Thanh toán " + order.code,
    createdBy: actor.userId!,
  };
  if (input.kind === "POINTS") {
    const used = await tx.payment.aggregate({
      where: { orderId: order.id, voidedAt: null, kind: "POINTS" },
      _sum: { amount: true },
    });
    const n = amount / p.redeemValue;
    if (
      !p.enabled ||
      !Number.isInteger(n) ||
      n < p.minPoints ||
      n > c.points ||
      (used._sum.amount ?? 0) * 100 > order.total * p.maxPercent
    )
      throw ruleViolation("Không đủ điểm hoặc vượt giới hạn đổi điểm");
    await tx.pointTransaction.create({ data: { ...data, amount: -n } });
  } else if (input.kind === "DEBT") {
    if (!p.debtEnabled || c.debt + amount > c.debtLimit)
      throw ruleViolation("Vượt hạn mức nợ của khách hoặc quán chưa bật ghi nợ");
    await tx.customerDebt.create({ data: { ...data, amount } });
  } else if (input.kind === "PREPAID") {
    const card =
      input.cardId &&
      (await tx.prepaidCard.findFirst({
        where: {
          id: input.cardId,
          ...(c.walletId
            ? { customer: { walletId: c.walletId, deletedAt: null } }
            : { branchId, customerId }),
        },
      }));
    if (!card) throw ruleViolation("Chọn thẻ của khách");
    const sums = await tx.prepaidTransaction.aggregate({
      where: { cardId: card.id },
      _sum: { amount: true },
    });
    if ((sums._sum.amount ?? 0) < amount) throw ruleViolation("Thẻ không đủ số dư");
    await tx.prepaidTransaction.create({ data: { ...data, cardId: card.id, amount: -amount } });
  } else {
    const booking = await tx.reservation.findFirst({
      where: { branchId, customerId, orderId: order.id, status: "ARRIVED" },
      include: { deposits: true },
    });
    const paid = await tx.payment.aggregate({
      where: { orderId: order.id, voidedAt: null, kind: "DEPOSIT" },
      _sum: { amount: true },
    });
    if (!booking || (paid._sum.amount ?? 0) > booking.deposits.reduce((s, d) => s + d.amount, 0))
      throw ruleViolation("Số cọc không đủ");
  }
}
export async function reverseTender(tx: Tx, actor: AuditActor, payment: Payment, reason: string) {
  if (!["POINTS", "DEBT", "PREPAID"].includes(payment.kind)) return;
  const where = { paymentId: payment.id, kind: "PAY" };
  const entry =
    payment.kind === "POINTS"
      ? await tx.pointTransaction.findFirstOrThrow({ where })
      : payment.kind === "DEBT"
        ? await tx.customerDebt.findFirstOrThrow({ where })
        : await tx.prepaidTransaction.findFirstOrThrow({ where });
  await lockCustomer(tx, actor.branchId, entry.customerId);
  const data = {
    branchId: actor.branchId,
    customerId: entry.customerId,
    orderId: payment.orderId,
    paymentId: payment.id,
    kind: "VOID",
    reason,
    createdBy: actor.userId!,
    amount: -entry.amount,
  };
  if (payment.kind === "POINTS") await tx.pointTransaction.create({ data });
  if (payment.kind === "DEBT") {
    if ((await member(tx, actor.branchId, entry.customerId)).debt < entry.amount)
      throw ruleViolation("Khoản nợ đã được thanh toán");
    await tx.customerDebt.create({ data });
  }
  if ("cardId" in entry)
    await tx.prepaidTransaction.create({ data: { ...data, cardId: String(entry.cardId) } });
}
export async function earn(tx: Tx, actor: AuditActor, o: Order) {
  if (!o.customerId) return;
  const { branchId, customerId } = o;
  await lockCustomer(tx, branchId, customerId);
  const p = await policy(tx, branchId);
  if (!p.enabled) return;
  const payments = await tx.payment.findMany({
    where: { orderId: o.id, voidedAt: null, kind: { in: ["POINTS", "DEBT"] } },
  });
  const excluded = payments.reduce((s, r) => s + r.amount, 0);
  if (!p.earnRedeemed && payments.some((r) => r.kind === "POINTS")) return;
  if (
    !p.earnDiscount &&
    (o.orderDiscount ||
      (o.benefits as { total?: number } | null)?.total ||
      (await tx.orderItem.count({
        where: { orderId: o.id, discount: { gt: 0 }, status: { not: "CANCELLED" } },
      })))
  )
    return;
  const base = o.total - excluded,
    amount = Math.floor(base / p.earnEvery);
  if (amount <= 0) return;
  await tx.order.update({
    where: { id: o.id },
    data: { loyaltySnapshot: { base, earnEvery: p.earnEvery, amount } },
  });
  await tx.pointTransaction.create({
    data: {
      branchId,
      customerId,
      orderId: o.id,
      amount,
      kind: "EARN",
      createdBy: actor.userId!,
      reason: "Tích điểm " + o.code,
    },
  });
}
export async function reverseEarn(tx: Tx, actor: AuditActor, orderId: string) {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  if (!o.customerId || !o.loyaltySnapshot) return;
  await lockCustomer(tx, actor.branchId, o.customerId);
  const { base, earnEvery } = o.loyaltySnapshot as { base: number; earnEvery: number };
  const refunds = await tx.refund.aggregate({ where: { orderId }, _sum: { amount: true } });
  const current = await tx.pointTransaction.aggregate({
    where: { orderId, kind: { in: ["EARN", "REFUND"] } },
    _sum: { amount: true },
  });
  const amount =
    Math.floor(Math.max(0, base - (refunds._sum.amount ?? 0)) / earnEvery) -
    (current._sum.amount ?? 0);
  if (amount)
    await tx.pointTransaction.create({
      data: {
        branchId: actor.branchId,
        customerId: o.customerId,
        orderId,
        amount,
        kind: "REFUND",
        createdBy: actor.userId!,
        reason: "Hoàn tiền " + o.code,
      },
    });
}
