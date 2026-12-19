import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { badRequest, ruleViolation } from "@/lib/errors";
import { currentDay } from "@/modules/inventory/ledger";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import { converted } from "./currency";
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/)
  .refine(
    (c) => c !== "VND" && Intl.supportedValuesOf("currency").includes(c),
    "Chọn mã ngoại tệ hợp lệ",
  );
export const currencyInput = z.object({
  code,
  day: z.iso.date(),
  rate: z
    .string()
    .trim()
    .regex(/^\d{1,8}([.]\d{1,6})?$/)
    .refine((r) => Number(r) > 0),
  active: z.boolean(),
});
export const foreignInput = z.object({
  code,
  minor: z.int().positive().max(2147483647),
  rateId: z.string().length(26),
});
const newest = [{ createdAt: "desc" as const }, { id: "desc" as const }];
export async function saveCurrency(
  a: AuditActor,
  d: z.infer<typeof currencyInput>,
  key: string | null,
) {
  const { branchId, userId } = a;
  if (!userId) throw badRequest("Cần đăng nhập");
  return runIdempotent(key, a, "currency.rate", d, async (tx) => {
    const where = { branchId, code: d.code };
    const c = await tx.currency.upsert({
      where: { branchId_code: where },
      create: { ...where, active: d.active },
      update: { active: d.active },
    });
    const row = await tx.exchangeRate.create({
      data: { currencyId: c.id, rate: d.rate, day: d.day, userId },
    });
    await writeAudit(tx, a, {
      action: "currency.rate",
      entityType: "currency",
      entityId: c.id,
      after: d,
    });
    return { id: row.id };
  });
}
export async function todayRates(branchId: string) {
  const day = await currentDay(branchId);
  const rows = await prisma.currency.findMany({
    where: { branchId, active: true },
    include: { rates: { where: { day }, take: 1, orderBy: newest } },
  });
  return rows.flatMap((c) =>
    c.rates.map((r) => ({ code: c.code, rate: r.rate.toFixed(6), rateId: r.id })),
  );
}
export async function convertCash(
  tx: Tx,
  branchId: string,
  day: string,
  d: z.infer<typeof foreignInput>,
) {
  const r = await tx.exchangeRate.findFirst({
    where: { day, currency: { branchId, active: true, code: d.code } },
    orderBy: newest,
  });
  if (!r || r.id !== d.rateId)
    throw ruleViolation(
      "Tỷ giá đã thay đổi hoặc chưa được khai báo cho ngày bán. Mở lại đơn để kiểm tra.",
    );
  const received = converted(d.minor, d.code, r.rate.toFixed(6));
  if (received <= 0 || received > 2147483647) throw badRequest("Số tiền quy đổi ngoài giới hạn");
  return { received, fields: { currency: d.code, originalAmount: d.minor, exchangeRate: r.rate } };
}
export async function exchangeDesk(branchId: string) {
  const day = await currentDay(branchId);
  const [rates, payments] = await Promise.all([
    prisma.exchangeRate.findMany({
      where: { currency: { branchId } },
      include: { currency: true },
      orderBy: newest,
      take: 150,
    }),
    prisma.payment.findMany({
      where: { branchId, currency: { not: "VND" }, voidedAt: null },
      include: { order: { select: { code: true } } },
      orderBy: { createdAt: "desc" },
      take: 150,
    }),
  ]);
  return {
    day,
    rates: rates.map((r) => ({
      id: r.id,
      day: r.day,
      code: r.currency.code,
      active: r.currency.active,
      rate: r.rate.toFixed(6),
    })),
    payments: payments.map((p) => ({
      id: p.id,
      order: p.order.code,
      day: p.businessDay,
      code: p.currency,
      original: p.originalAmount!,
      rate: Number(p.exchangeRate),
      amount: p.amount,
      change: p.change ?? 0,
    })),
  };
}
