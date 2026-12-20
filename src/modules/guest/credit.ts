import { workplace } from "@/modules/auth/branch-access";
import { depositRelations, depositSummary } from "@/modules/payments/deposit";
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, conflict, forbidden, ruleViolation } from "@/lib/errors";
import { transferContent } from "@/modules/payments/vietqr";
import { collectPayment } from "@/modules/payments/payments";
import type { AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import { P } from "@/modules/auth/permissions";
export const creditInput = z
  .object({
    branchCode: z.string().trim().toUpperCase().min(1).max(10).optional(),
    reference: z.string().trim().min(1).max(100),
    memo: z.string().trim().min(1).max(160),
    amount: z.int().positive().max(2000000000),
    direction: z.literal("IN"),
    currency: z.literal("VND"),
  })
  .strict();
export function signedCredit(body: string, timestamp: string, sig: string) {
  const secret = process.env.POS_CREDIT_SECRET;
  if (
    !secret ||
    secret.length < 32 ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !/^([0-9a-f]{64})$/.test(sig)
  )
    throw forbidden();
  const expected = createHmac("sha256", secret)
    .update(timestamp + "." + body)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(sig, "hex"))) throw forbidden();
  try {
    return creditInput.parse(JSON.parse(body));
  } catch {
    throw badRequest("Báo có không hợp lệ");
  }
}
export async function applyCredit(a: AuditActor, id: string, orderId: string, automatic = false) {
  const { branchId } = a;
  const c = await prisma.bankCredit.findFirst({ where: { branchId, id } });
  if (!c || c.paymentId || (automatic && c.orderId !== orderId))
    throw ruleViolation("Khoản này đã xử lý hoặc không còn khớp");
  const method = await prisma.paymentMethod.findFirst({
    where: { branchId, active: true, kind: "BANK" },
  });
  const o = await prisma.order.findFirst({
    where: { id: orderId, branchId, status: "OPEN" },
    include: depositRelations,
  });
  if (!method || !o || depositSummary(o).due !== c.amount)
    throw ruleViolation("Kiểm tra phương thức và số còn phải thu");
  return collectPayment(
    a,
    orderId,
    o.version,
    {
      methodId: method.id,
      amount: c.amount,
      print: true,
      openDrawer: false,
      reference: transferContent(o.code),
    },
    "incoming-" + id,
    { id, automatic },
  );
}
// Mã chi nhánh nằm trong nội dung đã ký. Không suy đoán từ mã đơn vì các cơ sở
// có thể cùng phát hành DH-000001.
export async function receiveBranchCredit(d: z.infer<typeof creditInput>) {
  const candidates = await prisma.branch.findMany({
    where: { active: true, deletedAt: null, ...(d.branchCode ? { code: d.branchCode } : {}) },
    select: { id: true },
    take: 2,
  });
  if (candidates.length !== 1) throw badRequest("Cần đúng mã chi nhánh trong báo có.");
  return receiveCredit(candidates[0].id, d);
}
export async function receiveCredit(branchId: string, d: z.infer<typeof creditInput>) {
  const memo = d.memo.toUpperCase().trim();
  const credit = await transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId} FOR UPDATE`;
    const old = await tx.bankCredit.findUnique({
      where: { branchId_reference: { branchId, reference: d.reference } },
    });
    if (old) {
      if (old.memo !== memo || old.amount !== d.amount)
        throw conflict("Mã báo có đã dùng với thông tin khác");
      return old;
    }
    const orders = await tx.order.findMany({
      where: { branchId, status: "OPEN", appOrderCode: null },
      select: { id: true, total: true, paidTotal: true, code: true, ...depositRelations },
    });
    const matches = orders.filter(
      (o) => transferContent(o.code) === memo && depositSummary(o).due === d.amount,
    );
    const orderId = matches.length === 1 ? matches[0].id : null;
    return tx.bankCredit.create({
      data: {
        branchId,
        reference: d.reference,
        memo,
        amount: d.amount,
        orderId,
        status: orderId ? "MATCHED" : "UNMATCHED",
      },
    });
  });
  if (credit.status === "MATCHED" && credit.orderId) {
    const p = await prisma.guestPolicy.findUnique({ where: { branchId } });
    if (p?.autoPay) {
      const account = await prisma.userBranchRole.findFirst({
        where: {
          ...workplace(branchId),
          userId: p.operatorId,
          user: { active: true, deletedAt: null },
          role: {
            branchId,
            deletedAt: null,
            permissions: { some: { permission: P.PAYMENT, scope: "ALL" } },
          },
        },
      });
      if (
        account &&
        !(await prisma.employee.count({
          where: { branchId, userId: p.operatorId, leftOn: { not: null } },
        }))
      ) {
        try {
          await applyCredit(
            { branchId, userId: p.operatorId, userName: "Đối soát tự động", deviceName: "Báo có" },
            credit.id,
            credit.orderId,
            true,
          );
        } catch {
          /* Bản ghi còn chờ để thu ngân kiểm tra khi ca đã đóng hoặc giá thay đổi. */
        }
      }
    }
  }
  publish({ branchId, type: "credit.changed" });
  return prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
}
