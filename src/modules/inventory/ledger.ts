import "server-only";
import type { Tx } from "@/lib/db";
import { ruleViolation, notFound, badRequest } from "@/lib/errors";
import { mulRatio } from "@/lib/money";
import type { Ingredient, Prisma } from "@/generated/prisma/client";
import type { AuditActor } from "@/modules/audit/audit";
import { businessDay } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";

export type Header = { branchId: string; businessDay: string; createdBy: string };
export async function currentDay(branchId: string) {
  const s = await getSettings(branchId);
  return businessDay(new Date(), s["day.cutoff"], s["day.timezone"]);
}
export function header(a: AuditActor, businessDay: string): Header {
  if (!a.userId) throw badRequest("Thiếu người lập phiếu");
  return { branchId: a.branchId, businessDay, createdBy: a.userId };
}

// Mọi thay đổi tồn, giá vốn và khóa kỳ cùng tuần tự hóa trên một dòng của chi nhánh.
export async function lockBooks(tx: Tx, branchId: string, initialize = false) {
  if (initialize)
    await tx.stockPolicy.upsert({
      where: { branchId },
      create: { branchId, allowNegative: false },
      update: {},
    });
  const [policy] = await tx.$queryRaw<
    { enabled: number; allowNegative: number }[]
  >`SELECT enabled, allow_negative AS allowNegative FROM stock_policies WHERE branch_id=${branchId} FOR UPDATE`;
  return policy;
}
export async function checkPeriod(tx: Tx, h: Header) {
  const lock = await tx.periodLock.findFirst({
    where: { branchId: h.branchId, businessDay: { gte: h.businessDay } },
  });
  if (lock) throw ruleViolation("Sổ đã khóa đến hết ngày " + lock.businessDay);
}
export function distinct(ids: string[]) {
  if (new Set(ids).size !== ids.length) throw badRequest("Có dòng bị trùng, vui lòng gộp số lượng");
}
export async function material(tx: Tx, branchId: string, id: string) {
  const row = await tx.ingredient.findFirst({
    where: { branchId, id },
    include: { conversions: true },
  });
  if (!row) throw notFound("Không tìm thấy nguyên liệu");
  return row;
}
export function checked(n: number) {
  if (!Number.isSafeInteger(n) || Math.abs(n) > 9_000_000_000_000_000)
    throw badRequest("Số lượng hoặc giá trị quá lớn");
  return n;
}
export function amount(n: number) {
  if (Math.abs(checked(n)) > 2_000_000_000) throw badRequest("Giá trị phiếu vượt giới hạn");
  return n;
}
export function scale(q: number, m: number) {
  const r = checked(mulRatio(q, m, 1000));
  if (q && m && !r) throw ruleViolation("Định lượng quá nhỏ, hãy dùng đơn vị cơ sở nhỏ hơn");
  return r;
}
export type Balance = { qty: number; value: number };
export function valuation(i: Ingredient, b: Balance, q: number) {
  return checked(
    i.costMode === "AVERAGE" && b.qty > 0 && b.value >= 0
      ? mulRatio(b.value, q, b.qty)
      : mulRatio(i.unitCost, q, 1000),
  );
}
export async function balance(tx: Tx, i: Ingredient, day?: string): Promise<Balance> {
  const sums = await tx.stockMovement.aggregate({
    where: {
      branchId: i.branchId,
      ingredientId: i.id,
      ...(day ? { businessDay: { lte: day } } : {}),
    },
    _sum: { qtyMilli: true, value: true },
  });
  return { qty: checked(Number(sums._sum.qtyMilli)), value: checked(Number(sums._sum.value)) };
}
export async function move(
  tx: Tx,
  h: Header,
  i: Ingredient,
  qtyMilli: number,
  source: Pick<
    Prisma.StockMovementUncheckedCreateInput,
    "kind" | "sourceId" | "sourceCode" | "note" | "itemId"
  >,
  value?: number,
) {
  const b = await balance(tx, i, h.businessDay);
  const v = checked(value ?? valuation(i, b, qtyMilli));
  await tx.stockMovement.create({
    data: { ...h, ...source, ingredientId: i.id, qtyMilli: checked(qtyMilli), value: v },
  });
  return { before: b.qty, value: v };
}
export async function account(tx: Tx, branchId: string, id: string) {
  const row = await tx.cashAccount.findFirst({ where: { id, branchId } });
  if (!row) throw notFound("Không tìm thấy quỹ");
  return row;
}
export async function entry(
  tx: Tx,
  h: Header,
  accountId: string,
  delta: number,
  source: string,
  sourceId: string,
  category: string,
  extra: { note?: string; includeInProfit?: boolean; supplierId?: string } = {},
) {
  await account(tx, h.branchId, accountId);
  return tx.cashEntry.create({
    data: { ...h, accountId, amount: amount(delta), source, sourceId, category, ...extra },
  });
}
type Source = "SALE" | "SHIFT" | "APP" | "REFUND" | "DEPOSIT";
export async function automatic(
  tx: Tx,
  h: Header,
  method: string,
  delta: number,
  source: Source,
  sourceId: string,
  category: string,
  includeInProfit = false,
) {
  if (!["CASH", "BANK", "CARD", "WALLET"].includes(method) || !delta) return;
  const autoKind = method === "CARD" ? "BANK" : method;
  const acc = await tx.cashAccount.findUnique({
    where: { branchId_autoKind: { branchId: h.branchId, autoKind } },
  });
  if (!acc) return;
  await lockBooks(tx, h.branchId);
  await checkPeriod(tx, h);
  await entry(tx, h, acc.id, delta, source, sourceId, category, { includeInProfit });
  return acc.id;
}
/** Dùng chung khi lập phiếu chi lương và khi chi từ bảng lương đã chốt (GĐ5). */
export async function salaryVoucher(
  tx: Tx,
  h: Header,
  paymentId: string,
  amountPaid: number,
  destination: { accountId: string } | { method: "CASH" | "BANK" | "WALLET" },
  category = "Lương nhân viên",
  note?: string,
) {
  if (amountPaid <= 0) throw badRequest("Số tiền lương phải lớn hơn 0");
  await lockBooks(tx, h.branchId);
  const existing = await tx.cashEntry.findFirst({
    where: { branchId: h.branchId, source: "SALARY", sourceId: paymentId },
  });
  if (existing) {
    if (
      existing.amount !== -amountPaid ||
      ("accountId" in destination && existing.accountId !== destination.accountId)
    )
      throw ruleViolation("Phiếu lương đã chi với thông tin khác");
    return existing.id;
  }
  await checkPeriod(tx, h);
  const accountId =
    "accountId" in destination
      ? destination.accountId
      : (
          await tx.cashAccount.findUnique({
            where: { branchId_autoKind: { branchId: h.branchId, autoKind: destination.method } },
          })
        )?.id;
  if (!accountId) throw ruleViolation("Chưa đặt quỹ mặc định cho hình thức trả lương này");
  return (
    await entry(tx, h, accountId, -amountPaid, "SALARY", paymentId, category, {
      note,
      includeInProfit: true,
    })
  ).id;
}
export async function reverseEntry(tx: Tx, actor: AuditActor, source: Source, sourceId: string) {
  const e = await tx.cashEntry.findFirst({ where: { branchId: actor.branchId, source, sourceId } });
  if (!e) return;
  const h = header(actor, e.businessDay);
  await lockBooks(tx, h.branchId);
  await checkPeriod(tx, h);
  await entry(
    tx,
    h,
    e.accountId,
    -e.amount,
    "VOID",
    e.sourceId,
    ("Hủy " + e.category).slice(0, 100),
    { includeInProfit: e.includeInProfit },
  );
}
