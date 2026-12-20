import { reconcileDeposits } from "./deposits";
import { automatic, header, reverseEntry } from "@/modules/inventory/ledger";
import "server-only";
import type { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, conflict, notFound, ruleViolation } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { formatMoney } from "@/lib/format";
import { newId } from "@/lib/id";
import { Prisma } from "@/generated/prisma/client";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { getSettings } from "@/modules/settings/settings";
import { publish } from "@/modules/realtime/bus";
import { enqueue, kickWorker } from "@/modules/queue/queue";
import { nextSequence, formatDocCode } from "@/modules/sequences/sequences";
import { queuePrint } from "@/modules/printing/print-service";
import { cashVoucherDoc, shiftDoc, type ShiftData } from "@/modules/printing/docs";
import { getTemplateOptions, storeInfo } from "@/modules/printing/template-service";
import {
  NO_RECEIPT_PRINTER,
  openCashDrawer,
  receiptPrinter,
} from "@/modules/printing/receipt-printer";
import { runIdempotent } from "@/modules/system/idempotency";
import { awayOrderName, ORDER_NAME_SELECT } from "@/modules/orders/label";
import { lockOpenShift, requireShift } from "./lock";
import {
  CASH_KIND_LABEL,
  cashTransactionSchema,
  closeShiftSchema,
  countTotal,
  drawerSchema,
  openShiftSchema,
  shiftName,
  type CashKind,
  type LastShiftInfo,
  type ShiftSummary,
  type ShiftView,
} from "./shared";

// Ca và thu chi (1B.4, KE-HOACH 5.4): mở ca, phiếu thu chi trong ca, kết ca, phiếu bàn giao ca.
// Quán một két tiền nên mỗi lúc chỉ một ca đang mở (chỉ mục duy nhất trên cột open_slot).

type Db = Tx | typeof prisma;
type ShiftRow = Prisma.ShiftGetPayload<object>;

function changed(branchId: string, shiftId: string) {
  publish({ type: "shift.changed", branchId, data: { shiftId } });
}

async function names(db: Db, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map<string, string>();
  const users = await db.user.findMany({
    where: { id: { in: list } },
    select: { id: true, displayName: true },
  });
  return new Map(users.map((u) => [u.id, u.displayName]));
}

// ───────────────────────────── Số liệu của ca ─────────────────────────────

async function shiftPayments(db: Db, shiftId: string) {
  const select = {
    orderId: true,
    kind: true,
    methodName: true,
    amount: true,
    terminal: true,
    currency: true,
    originalAmount: true,
    change: true,
  };
  const own = await db.payment.findMany({
    where: { shiftId },
    select: { ...select, createdBy: true, voidShiftId: true, voidedAt: true },
  });
  const voidedHere = await db.payment.findMany({
    where: { voidShiftId: shiftId, OR: [{ shiftId: null }, { shiftId: { not: shiftId } }] },
    select,
  });
  // Thu và hủy trong cùng ca thì bỏ cả hai. Hủy ở ca sau không sửa số ca trước.
  return { own: own.filter((p) => !p.voidedAt || p.voidShiftId !== shiftId), voidedHere };
}

type ShiftPayments = Awaited<ReturnType<typeof shiftPayments>>;

async function shiftDeposits(
  db: Db,
  branchId: string,
  shiftId: string,
  own: ShiftPayments["own"],
  voidedHere: ShiftPayments["voidedHere"],
) {
  const applied = new Map<string, number>();
  for (const p of own) {
    if (p.kind === "DEPOSIT") applied.set(p.orderId, (applied.get(p.orderId) ?? 0) + p.amount);
  }
  const reversed = voidedHere.reduce((s, p) => s + (p.kind === "DEPOSIT" ? p.amount : 0), 0);
  // Lấy cả phiếu chưa nhận bàn và nguồn cọc từ các ca trước của các đơn vừa dùng cọc.
  const entries = await db.reservationDeposit.findMany({
    where: {
      branchId,
      OR: [
        { shiftId, kind: { in: ["RECEIVE", "RETURN"] } },
        ...(applied.size
          ? [{ kind: "RECEIVE", reservation: { orderId: { in: [...applied.keys()] } } }]
          : []),
      ],
    },
    select: {
      shiftId: true,
      method: true,
      kind: true,
      amount: true,
      reservation: { select: { orderId: true } },
    },
  });
  return reconcileDeposits(shiftId, entries, applied, reversed);
}

/** Số dư bàn giao của chi nhánh, kể cả cọc từ ca trước và phiếu chưa xếp bàn. */
async function heldDeposits(db: Db, branchId: string) {
  const balances = await db.reservationDeposit.groupBy({
    by: ["reservationId"],
    where: {
      branchId,
      kind: { in: ["RECEIVE", "RETURN"] },
      reservation: { branchId, status: "BOOKED" },
    },
    _sum: { amount: true },
    having: { amount: { _sum: { gt: 0 } } },
  });
  return {
    total: balances.reduce((sum, row) => sum + (row._sum.amount ?? 0), 0),
    bookings: balances.length,
  };
}

/**
 * Tính số liệu ca từ các khoản thu, phiếu thu chi, hóa đơn (T1B.14):
 * tiền mặt lý thuyết = đầu ca + tiền mặt thu trong ca + phiếu thu − phiếu chi
 * − tiền mặt của ca trước bị hủy trong ca này − tiền mặt hoàn cho khách (2.2).
 */
export async function computeSummary(
  db: Db,
  branchId: string,
  shift: {
    id: string;
    openingCash: number;
    openedAt: Date;
    closedAt: Date | null;
    status?: string;
  },
): Promise<ShiftSummary> {
  const S = shift.id;
  const end = shift.closedAt ?? new Date();
  const { own, voidedHere } = await shiftPayments(db, S);
  const deposits = await shiftDeposits(db, branchId, S, own, voidedHere);
  // Khi kết ca, lưu số dư vào cùng bản chốt. Không lấy số dư hiện tại khi đọc ca đã đóng.
  if (shift.status !== "CLOSED") deposits.held = await heldDeposits(db, branchId);

  const methods = new Map<string, { kind: string; name: string; amount: number; count: number }>();
  const cards = new Map<string, { terminal: string; amount: number; count: number }>();
  const add = (
    p: { kind: string; methodName: string; amount: number; terminal: string | null },
    sign: 1 | -1,
  ) => {
    const key = `${p.kind}:${p.methodName}`;
    const m = methods.get(key) ?? { kind: p.kind, name: p.methodName, amount: 0, count: 0 };
    m.amount += sign * p.amount;
    if (sign > 0) m.count += 1;
    methods.set(key, m);
    if (p.kind === "CARD") {
      const t = p.terminal || "Không ghi máy POS";
      const c = cards.get(t) ?? { terminal: t, amount: 0, count: 0 };
      c.amount += sign * p.amount;
      if (sign > 0) c.count += 1;
      cards.set(t, c);
    }
  };
  const foreign = new Map<
    string,
    { code: string; expected: number; converted: number; change: number }
  >();
  function physical(
    p: { currency: string; amount: number; originalAmount: number | null; change: number | null },
    sign: number,
  ) {
    if (p.currency === "VND") return p.amount;
    const r = foreign.get(p.currency) ?? { code: p.currency, expected: 0, converted: 0, change: 0 };
    r.expected += sign * (p.originalAmount ?? 0);
    r.converted += sign * p.amount;
    r.change += sign * (p.change ?? 0);
    foreign.set(p.currency, r);
    return -(p.change ?? 0);
  }
  let cashSales = 0;
  for (const p of own) {
    add(p, 1);
    if (p.kind === "CASH") cashSales += physical(p, 1);
  }
  let cashVoids = 0;
  for (const p of voidedHere) {
    add(p, -1);
    if (p.kind === "CASH") cashVoids += physical(p, -1);
  }

  // Phiếu hoàn tiền lập trong ca (KE-HOACH 5.4 "Quy tắc hoàn tiền"): tiền mặt lấy từ két ca này
  const refundRows = await db.refund.findMany({
    where: { shiftId: S },
    select: { kind: true, methodName: true, amount: true },
  });
  const refundMethods = new Map<
    string,
    { kind: string; name: string; amount: number; count: number }
  >();
  for (const r of refundRows) {
    const key = `${r.kind}:${r.methodName}`;
    const m = refundMethods.get(key) ?? { kind: r.kind, name: r.methodName, amount: 0, count: 0 };
    m.amount += r.amount;
    m.count += 1;
    refundMethods.set(key, m);
  }
  const cashRefunds = refundRows.filter((r) => r.kind === "CASH").reduce((a, r) => a + r.amount, 0);

  const tx = await db.cashTransaction.findMany({
    where: { shiftId: S, voidedAt: null },
    orderBy: { createdAt: "asc" },
  });
  // Cọc đã nhận từ trước không phải một lần thu tiền tại quầy.
  const collectorIds = [
    ...new Set(own.flatMap((p) => (p.kind !== "DEPOSIT" && p.createdBy ? [p.createdBy] : []))),
  ];
  const staff = await names(db, [...collectorIds, ...tx.map((t) => t.createdBy)]);
  const collectors = collectorIds
    .flatMap((id) => staff.get(id) ?? [])
    .sort((a, b) => a.localeCompare(b, "vi"));
  const cashIn = tx.filter((t) => t.kind === "IN").reduce((s, t) => s + t.amount, 0);
  const cashOut = tx.filter((t) => t.kind === "OUT").reduce((s, t) => s + t.amount, 0);

  const orders = await db.order.findMany({
    where: { shiftId: S, status: "COMPLETED" },
    select: { id: true, total: true, orderDiscount: true },
  });
  const itemDiscount = orders.length
    ? ((
        await db.orderItem.aggregate({
          where: { orderId: { in: orders.map((o) => o.id) }, status: { not: "CANCELLED" } },
          _sum: { discount: true },
        })
      )._sum.discount ?? 0)
    : 0;
  const window = { gte: shift.openedAt, lt: end };
  const cancelledItems = await db.orderItem.count({
    where: { status: "CANCELLED", cancelledAt: window, order: { branchId } },
  });
  const cancelledOrders = await db.order.count({
    where: { branchId, status: "CANCELLED", cancelledAt: window },
  });
  const open = await db.order.findMany({
    where: { branchId, status: "OPEN" },
    select: {
      ...ORDER_NAME_SELECT,
      tables: { where: { releasedAt: null }, select: { table: { select: { name: true } } } },
    },
    orderBy: { openedAt: "asc" },
  });

  return {
    deposits,
    collectors,
    foreign: [...foreign.values()],
    openingCash: shift.openingCash,
    cashSales,
    cashVoids,
    cashRefunds,
    refunds: {
      count: refundRows.length,
      amount: refundRows.reduce((a, r) => a + r.amount, 0),
      byMethod: [...refundMethods.values()].sort((a, b) => order(a.kind) - order(b.kind)),
    },
    cashIn,
    cashOut,
    expectedCash: shift.openingCash + cashSales - cashVoids - cashRefunds + cashIn - cashOut,
    byMethod: [...methods.values()].sort((a, b) => order(a.kind) - order(b.kind)),
    cards: [...cards.values()],
    receipts: orders.length,
    revenue: orders.reduce((s, o) => s + o.total, 0),
    discount: orders.reduce((s, o) => s + o.orderDiscount, 0) + itemDiscount,
    vouchers: tx.map((t) => ({
      id: t.id,
      code: t.code,
      kind: t.kind as CashKind,
      category: t.category,
      amount: t.amount,
      person: t.person,
      note: t.note,
      at: t.createdAt.toISOString(),
      by: staff.get(t.createdBy) ?? "",
    })),
    cancelledItems,
    cancelledOrders,
    openOrders: {
      count: open.length,
      labels: open.map((o) =>
        o.tables.length ? o.tables.map((t) => t.table.name).join(" + ") : awayOrderName(o),
      ),
    },
  };
}

const KIND_ORDER = ["CASH", "BANK", "CARD", "APP"];
const order = (kind: string) => {
  const i = KIND_ORDER.indexOf(kind);
  return i < 0 ? 99 : i;
};

async function toView(db: Db, row: ShiftRow): Promise<ShiftView> {
  const who = await names(db, [row.openedBy, row.closedBy]);
  const summary =
    row.status === "CLOSED" && row.summary
      ? (row.summary as unknown as ShiftSummary)
      : await computeSummary(db, row.branchId, row);
  // Phiếu cũ chưa lưu chi tiết cọc. Chỉ bổ sung phần đối soát, giữ nguyên số liệu đã chốt.
  if (!summary.deposits) {
    const { own, voidedHere } = await shiftPayments(db, row.id);
    summary.deposits = await shiftDeposits(db, row.branchId, row.id, own, voidedHere);
  }
  return {
    id: row.id,
    code: row.code,
    name: shiftName(row.dayIndex, row.businessDay),
    businessDay: row.businessDay,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    openedBy: who.get(row.openedBy) ?? "",
    openedById: row.openedBy,
    closedAt: row.closedAt?.toISOString() ?? null,
    closedBy: row.closedBy ? (who.get(row.closedBy) ?? "") : null,
    countedCash: row.countedCash,
    difference: row.difference,
    diffReason: row.diffReason,
    cashCount: (row.cashCount as ShiftView["cashCount"]) ?? null,
    cardCheck: (row.cardCheck as ShiftView["cardCheck"]) ?? null,
    printCount: row.printCount,
    summary,
  };
}

/** Ca đang mở của quán (kèm số liệu tới lúc này) và tóm tắt ca vừa kết, cho màn thu ngân. */
export async function currentShift(branchId: string): Promise<{
  shift: ShiftView | null;
  last: LastShiftInfo | null;
}> {
  const row = await prisma.shift.findFirst({ where: { branchId, openSlot: 1 } });
  const lastRow = await prisma.shift.findFirst({
    where: { branchId, status: "CLOSED" },
    orderBy: { closedAt: "desc" },
  });
  let last: LastShiftInfo | null = null;
  // Phần gợi ý bàn giao chỉ dùng ca có giờ kết thúc. Dữ liệu nhập cũ có thể thiếu trường này.
  if (lastRow?.closedAt) {
    const who = await names(prisma, [lastRow.closedBy]);
    last = {
      name: shiftName(lastRow.dayIndex, lastRow.businessDay),
      closedAt: lastRow.closedAt.toISOString(),
      closedBy: who.get(lastRow.closedBy ?? "") ?? "",
      openingCash: lastRow.openingCash,
      countedCash: lastRow.countedCash,
      difference: lastRow.difference,
    };
  }
  return { shift: row ? await toView(prisma, row) : null, last };
}

/** Trạng thái ca gọn cho thanh trên cùng, màn đăng nhập. */
export async function shiftStatus(branchId: string) {
  const row = await prisma.shift.findFirst({ where: { branchId, openSlot: 1 } });
  if (!row) return null;
  const who = await names(prisma, [row.openedBy]);
  return {
    id: row.id,
    name: shiftName(row.dayIndex, row.businessDay),
    openedAt: row.openedAt.toISOString(),
    openedBy: who.get(row.openedBy) ?? "",
  };
}

// ───────────────────────────── Mở ca ─────────────────────────────

export async function openShift(actor: AuditActor, raw: unknown, idempotencyKey?: string | null) {
  const input = openShiftSchema.parse(raw);
  const s = await getSettings(actor.branchId);
  const now = new Date();
  const day = businessDay(now, s["day.cutoff"], s["day.timezone"]);
  let id: string;
  try {
    ({ id } = await runIdempotent(idempotencyKey, actor, "shift.open", input, async (tx) => {
      const open = await lockOpenShift(tx, actor.branchId, "update");
      if (open) throw await alreadyOpen(tx, open.id);
      const dayIndex =
        (await tx.shift.count({ where: { branchId: actor.branchId, businessDay: day } })) + 1;
      const code = formatDocCode("CA", await nextSequence(actor.branchId, "CA", "", tx));
      const created = await tx.shift.create({
        data: {
          branchId: actor.branchId,
          code,
          businessDay: day,
          dayIndex,
          openSlot: 1,
          openedBy: actor.userId!,
          openedAt: now,
          openingCash: input.openingCash,
          openingNote: input.note || null,
        },
      });
      await writeAudit(tx, actor, {
        action: "shift.open",
        entityType: "shift",
        entityId: created.id,
        entityLabel: `${shiftName(dayIndex, day)} (${code})`,
        after: { tien_dau_ca: input.openingCash, ...(input.note ? { ghi_chu: input.note } : {}) },
      });
      return { id: created.id };
    }));
  } catch (e) {
    // Hai máy bấm mở ca cùng lúc: chỉ mục duy nhất giữ lại một ca
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const open = await prisma.shift.findFirst({
        where: { branchId: actor.branchId, openSlot: 1 },
      });
      if (open) throw await alreadyOpen(prisma, open.id);
    }
    throw e;
  }
  // Mở két để bỏ tiền lẻ đầu ca; máy in lỗi không làm hỏng việc mở ca
  let printError: string | null = null;
  try {
    await openCashDrawer(actor.branchId, `drawer:shift-open:${id}`);
  } catch (e) {
    printError = e instanceof Error ? e.message : String(e);
  }
  changed(actor.branchId, id);
  const view = await toView(prisma, await prisma.shift.findUniqueOrThrow({ where: { id } }));
  return { shift: view, printError };
}

async function alreadyOpen(db: Db, id: string) {
  const row = await db.shift.findUniqueOrThrow({ where: { id } });
  const who = await names(db, [row.openedBy]);
  return conflict(
    `${shiftName(row.dayIndex, row.businessDay)} của ${who.get(row.openedBy) ?? "người khác"} đang mở. ` +
      "Kết ca đó trước khi mở ca mới.",
    { shiftId: row.id },
  );
}

// ───────────────────────────── Phiếu thu, phiếu chi ─────────────────────────────

export async function createCashTransaction(
  actor: AuditActor,
  raw: unknown,
  idempotencyKey?: string | null,
) {
  const input = cashTransactionSchema.parse(raw);
  const s = await getSettings(actor.branchId);
  const result = await runIdempotent(idempotencyKey, actor, "cash.voucher", input, async (tx) => {
    const shift = await requireShift(tx, actor.branchId, "lập phiếu thu chi");
    const prefix = input.kind === "IN" ? "PT" : "PC";
    const code = formatDocCode(prefix, await nextSequence(actor.branchId, prefix, "", tx));
    const row = await tx.cashTransaction.create({
      data: {
        branchId: actor.branchId,
        shiftId: shift.id,
        code,
        kind: input.kind,
        category: input.category,
        includeInProfit: input.includeInProfit,
        amount: input.amount,
        person: input.person || null,
        note: input.note || null,
        businessDay: businessDay(new Date(), s["day.cutoff"], s["day.timezone"]),
        createdBy: actor.userId!,
      },
    });
    const accountId = await automatic(
      tx,
      header(actor, row.businessDay),
      "CASH",
      row.kind === "IN" ? row.amount : -row.amount,
      "SHIFT",
      row.id,
      row.category,
      row.includeInProfit,
    );
    if (row.includeInProfit && !accountId)
      throw ruleViolation("Cần đặt quỹ tiền mặt mặc định trước khi tính phiếu vào lãi lỗ.");
    if (accountId) await tx.cashTransaction.update({ where: { id: row.id }, data: { accountId } });
    await writeAudit(tx, actor, {
      action: input.kind === "IN" ? "cash.in" : "cash.out",
      entityType: "cash_transaction",
      entityId: row.id,
      entityLabel: `${CASH_KIND_LABEL[input.kind]} ${code}`,
      after: {
        loai_phieu: input.category,
        so_tien: input.amount,
        ...(input.person ? { nguoi: input.person } : {}),
        ...(input.note ? { ghi_chu: input.note } : {}),
      },
    });
    return { id: row.id, code, shiftId: shift.id };
  });
  // Lưu là in phiếu và mở két (tiền vào, ra két); lỗi máy in không làm mất phiếu
  let printError: string | null = null;
  try {
    if (input.print ?? true)
      await printVoucher(actor.branchId, result.id, `print:cash:${result.id}`);
    else await openCashDrawer(actor.branchId, `drawer:cash:${result.id}`);
  } catch (e) {
    printError = e instanceof Error ? e.message : String(e);
  }
  changed(actor.branchId, result.shiftId);
  return { ...result, printError };
}

async function printVoucher(branchId: string, id: string, dedupeKey: string, reprint = false) {
  const printer = await receiptPrinter(branchId);
  if (!printer) throw notFound(NO_RECEIPT_PRINTER);
  const t = await prisma.cashTransaction.findUniqueOrThrow({ where: { id } });
  const shift = await prisma.shift.findUniqueOrThrow({ where: { id: t.shiftId } });
  const who = await names(prisma, [t.createdBy]);
  const doc = cashVoucherDoc(
    {
      kind: t.kind as CashKind,
      code: t.code,
      at: t.createdAt.toISOString(),
      shift: shiftName(shift.dayIndex, shift.businessDay),
      cashier: who.get(t.createdBy) ?? "",
      category: t.category,
      amount: t.amount,
      person: t.person,
      note: t.note,
      reprint,
    },
    await storeInfo(branchId),
  );
  await queuePrint({ branchId, printerId: printer.id, doc, openDrawer: !reprint, dedupeKey });
  kickWorker();
}

/** In lại phiếu thu, phiếu chi (không mở két). */
export async function reprintVoucher(actor: AuditActor, id: string) {
  const t = await prisma.cashTransaction.findFirst({ where: { id, branchId: actor.branchId } });
  if (!t) throw notFound("Không tìm thấy phiếu");
  await printVoucher(actor.branchId, id, `print:cash:${id}:${newId()}`, true);
  return { ok: true };
}

/** Hủy phiếu lập nhầm khi ca chưa kết: cần quyền hoàn tiền (thu ngân: PIN quản lý). */
export async function voidCashTransaction(
  actor: AuditActor,
  id: string,
  reason: string,
  approvedBy: { id: string; name: string } | null,
) {
  const shiftId = await transaction(async (tx) => {
    const t = await tx.cashTransaction.findFirst({ where: { id, branchId: actor.branchId } });
    if (!t) throw notFound("Không tìm thấy phiếu");
    if (t.voidedAt) throw ruleViolation("Phiếu này đã hủy");
    if (
      (await tx.prepaidTransaction.findFirst({ where: { voucherId: id } })) ||
      (await tx.customerDebt.findFirst({ where: { voucherId: id } })) ||
      (await tx.reservationDeposit.findFirst({ where: { voucherId: id } }))
    )
      throw ruleViolation("Phiếu gắn với giao dịch khách hàng, không thể hủy riêng.");
    const open = await lockOpenShift(tx, actor.branchId);
    if (open?.id !== t.shiftId) throw ruleViolation("Phiếu thuộc ca đã kết, không hủy được nữa");
    await reverseEntry(tx, actor, "SHIFT", id);
    await tx.cashTransaction.update({
      where: { id },
      data: {
        voidedAt: new Date(),
        voidedBy: actor.userId,
        voidApprovedBy: approvedBy?.id ?? null,
        voidReason: reason,
      },
    });
    await writeAudit(tx, actor, {
      action: "cash.void",
      entityType: "cash_transaction",
      entityId: id,
      entityLabel: `${CASH_KIND_LABEL[t.kind as CashKind]} ${t.code}`,
      before: { loai_phieu: t.category, so_tien: t.amount },
      reason,
      approvedBy,
      sensitive: true,
    });
    return t.shiftId;
  });
  changed(actor.branchId, shiftId);
  return { ok: true };
}

// ───────────────────────────── Kết ca ─────────────────────────────

export async function closeShift(
  actor: AuditActor,
  shiftId: string,
  raw: unknown,
  idempotencyKey?: string | null,
) {
  const input = closeShiftSchema.parse(raw);
  const counted = input.cashCount?.length ? countTotal(input.cashCount) : input.countedCash;
  if (counted !== input.countedCash)
    throw badRequest("Tổng tiền đếm theo mệnh giá không khớp số tiền đếm được");
  const backupAfterClose = (await getSettings(actor.branchId))["backup.afterShiftClose"];
  const req = { shiftId, input };
  const result = await runIdempotent(idempotencyKey, actor, "shift.close", req, async (tx) => {
    const open = await lockOpenShift(tx, actor.branchId, "update");
    const row = await tx.shift.findFirst({ where: { id: shiftId, branchId: actor.branchId } });
    if (!row) throw notFound("Không tìm thấy ca");
    if (row.status === "CLOSED" || open?.id !== row.id) throw ruleViolation("Ca này đã kết");
    const closedAt = new Date();
    const summary = await computeSummary(tx, actor.branchId, { ...row, closedAt });
    if (summary.expectedCash !== input.expectedCash)
      throw conflict(
        `Vừa có thu chi mới, tiền mặt lý thuyết đổi thành ${formatMoney(summary.expectedCash)}đ. ` +
          "Kiểm tra lại rồi kết ca.",
        { expectedCash: summary.expectedCash },
      );
    const difference = counted - summary.expectedCash;
    const reason = input.reason?.trim() || null;
    const check = (summary.foreign ?? []).map((r) => {
      const f = input.foreignCount?.find((f) => f.code === r.code);
      if (!f || r.expected !== f.expected) throw badRequest("Đếm lại ngoại tệ theo số liệu của ca");
      if (r.expected !== f.counted && !reason) throw badRequest("Ghi lý do chênh lệch ngoại tệ");
      return { ...r, counted: f.counted };
    });
    summary.foreign = check;
    if (difference !== 0 && !reason)
      throw badRequest(
        `Tiền đếm ${difference > 0 ? "thừa" : "thiếu"} ${formatMoney(Math.abs(difference))}đ. ` +
          "Ghi lý do chênh lệch trước khi kết ca.",
      );
    // Đối chiếu tiền thẻ theo từng máy POS (1B.3.15): số trên phiếu tổng kết của máy POS
    const slips = new Map((input.cardSlips ?? []).map((c) => [c.terminal, c.amount]));
    const terminals = new Set([...summary.cards.map((c) => c.terminal), ...slips.keys()]);
    const cardCheck = [...terminals].map((terminal) => ({
      terminal,
      expected: summary.cards.find((c) => c.terminal === terminal)?.amount ?? 0,
      slip: slips.get(terminal) ?? null,
    }));
    await tx.shift.update({
      where: { id: row.id },
      data: {
        status: "CLOSED",
        openSlot: null,
        closedBy: actor.userId,
        closedAt,
        expectedCash: summary.expectedCash,
        foreignCount: check,
        countedCash: counted,
        difference,
        diffReason: reason,
        cashCount: input.cashCount?.length
          ? input.cashCount.filter((c) => c.qty > 0)
          : Prisma.DbNull,
        cardCheck: cardCheck.length ? cardCheck : Prisma.DbNull,
        summary: summary as never,
      },
    });
    const cardDiff = cardCheck.filter((c) => c.slip != null && c.slip !== c.expected);
    await writeAudit(tx, actor, {
      action: "shift.close",
      entityType: "shift",
      entityId: row.id,
      entityLabel: `${shiftName(row.dayIndex, row.businessDay)} (${row.code})`,
      after: {
        tien_ly_thuyet: summary.expectedCash,
        tien_dem: counted,
        chenh_lech: difference,
        so_hoa_don: summary.receipts,
        doanh_thu: summary.revenue,
        ...(cardDiff.length
          ? {
              lech_the: cardDiff
                .map((c) => `${c.terminal} ${formatMoney((c.slip ?? 0) - c.expected)}`)
                .join(", "),
            }
          : {}),
      },
      reason,
      sensitive: difference !== 0 || cardDiff.length > 0,
    });
    // Sao lưu sau kết ca (1B.7.1): chạy sau 2 phút để không tranh với việc in phiếu bàn giao.
    // Tạo trong cùng giao dịch nên chỉ có khi kết ca thành công, mã chống trùng theo ca.
    if (backupAfterClose) {
      await enqueue(
        {
          branchId: actor.branchId,
          type: "backup",
          payload: { reason: "ket-ca", shiftId: row.id },
          label: `Sao lưu sau kết ca · ${row.code}`,
          dedupeKey: `backup:shift:${row.id}`,
          runAt: new Date(closedAt.getTime() + BACKUP_AFTER_CLOSE_MS),
          maxAttempts: 5,
        },
        tx,
      );
    }
    return { id: row.id };
  });
  let printError: string | null = null;
  if (input.print ?? true) {
    try {
      await printShift(actor.branchId, result.id, false);
    } catch (e) {
      printError = e instanceof Error ? e.message : String(e);
    }
  }
  changed(actor.branchId, result.id);
  const view = await toView(
    prisma,
    await prisma.shift.findUniqueOrThrow({ where: { id: result.id } }),
  );
  return { shift: view, printError };
}

/** Khoảng chờ từ lúc kết ca đến lúc sao lưu. */
export const BACKUP_AFTER_CLOSE_MS = 2 * 60_000;

/** Nút "Mở két" ngoài giao dịch (2.10.3, quyết định 91): phải có lý do, quyền kiểm tra ở API. */
export async function openDrawerManually(
  actor: AuditActor,
  raw: z.input<typeof drawerSchema>,
  approvedBy: { id: string; name: string } | null,
) {
  const { reason } = drawerSchema.parse(raw);
  await openCashDrawer(actor.branchId, `drawer:manual:${newId()}`);
  await writeAudit(prisma, actor, {
    action: "cash.drawer_open",
    entityType: "drawer",
    entityLabel: "Mở két ngoài giao dịch",
    reason,
    approvedBy,
  });
  return { ok: true };
}

/** Mở két để đếm tiền lúc kết ca (ghi nhật ký như mọi lần mở két không có giao dịch). */
export async function openDrawerForCount(actor: AuditActor, shiftId: string) {
  const row = await prisma.shift.findFirst({ where: { id: shiftId, branchId: actor.branchId } });
  if (!row || row.status !== "OPEN") throw ruleViolation("Ca này đã kết");
  await openCashDrawer(actor.branchId, `drawer:count:${shiftId}:${newId()}`);
  await writeAudit(prisma, actor, {
    action: "cash.drawer_open",
    entityType: "shift",
    entityId: shiftId,
    entityLabel: `${shiftName(row.dayIndex, row.businessDay)} (${row.code})`,
    reason: "Đếm tiền kết ca",
  });
  return { ok: true };
}

// ───────────────────────────── Phiếu bàn giao ca, danh sách ca ─────────────────────────────

function shiftData(v: ShiftView, reprint: boolean): ShiftData {
  const s = v.summary;
  return {
    code: `${v.name} · ${v.code}`,
    cashier: v.openedBy,
    collectors: s.collectors,
    closedBy: v.closedBy,
    openedAt: v.openedAt,
    closedAt: v.closedAt,
    receiptCount: s.receipts,
    revenue: s.revenue,
    discountTotal: s.discount,
    deposits: s.deposits,
    payments: s.byMethod
      .filter((m) => m.kind !== "DEPOSIT")
      .map((m) => ({ label: m.name, amount: m.amount })),
    cards: v.cardCheck?.map((c) => ({ terminal: c.terminal, amount: c.expected, slip: c.slip })),
    openingCash: s.openingCash,
    cashIn: s.vouchers
      .filter((t) => t.kind === "IN")
      .map((t) => ({ label: `${t.code} ${t.category}`, amount: t.amount })),
    cashOut: s.vouchers
      .filter((t) => t.kind === "OUT")
      .map((t) => ({ label: `${t.code} ${t.category}`, amount: t.amount })),
    cashSales: s.cashSales,
    cashVoids: s.cashVoids,
    cashRefunds: s.cashRefunds ?? 0,
    refunds: (s.refunds?.byMethod ?? []).map((m) => ({ label: m.name, amount: m.amount })),
    expectedCash: s.expectedCash,
    foreign: s.foreign,
    countedCash: v.countedCash,
    diffReason: v.diffReason,
    cancelledItems: s.cancelledItems,
    cancelledOrders: s.cancelledOrders,
    reprint,
  };
}

async function printShift(branchId: string, shiftId: string, reprint: boolean) {
  const printer = await receiptPrinter(branchId);
  if (!printer) throw notFound(NO_RECEIPT_PRINTER);
  const row = await prisma.shift.update({
    where: { id: shiftId },
    data: { printCount: { increment: 1 } },
  });
  const view = await toView(prisma, row);
  const doc = shiftDoc(
    shiftData(view, reprint),
    await getTemplateOptions(branchId, "SHIFT"),
    await storeInfo(branchId),
  );
  await queuePrint({
    branchId,
    printerId: printer.id,
    doc,
    dedupeKey: `print:shift:${shiftId}:${row.printCount}`,
  });
  kickWorker();
  return { printer: printer.name };
}

/** In lại phiếu bàn giao ca (1B.4.5), ghi nhật ký. Ca đang mở thì in số liệu tới lúc này. */
export async function reprintShift(actor: AuditActor, shiftId: string, onlyUser?: string) {
  const row = await getShiftRow(actor.branchId, shiftId, onlyUser);
  const r = await printShift(actor.branchId, row.id, true);
  await writeAudit(prisma, actor, {
    action: "shift.reprint",
    entityType: "shift",
    entityId: row.id,
    entityLabel: `${shiftName(row.dayIndex, row.businessDay)} (${row.code})`,
  });
  return r;
}

async function getShiftRow(branchId: string, id: string, onlyUser?: string) {
  const row = await prisma.shift.findFirst({ where: { id, branchId } });
  if (!row) throw notFound("Không tìm thấy ca");
  if (onlyUser && row.openedBy !== onlyUser && row.closedBy !== onlyUser)
    throw notFound("Không tìm thấy ca");
  return row;
}

export async function getShift(branchId: string, id: string, onlyUser?: string) {
  return toView(prisma, await getShiftRow(branchId, id, onlyUser));
}

/** Danh sách ca theo ngày bán hàng (mới nhất trước). `onlyUser`: chỉ ca người đó mở hoặc kết. */
export async function listShifts(
  branchId: string,
  opts: { from?: string; to?: string; onlyUser?: string },
) {
  const rows = await prisma.shift.findMany({
    where: {
      branchId,
      ...(opts.from || opts.to
        ? {
            businessDay: {
              ...(opts.from ? { gte: opts.from } : {}),
              ...(opts.to ? { lte: opts.to } : {}),
            },
          }
        : {}),
      ...(opts.onlyUser ? { OR: [{ openedBy: opts.onlyUser }, { closedBy: opts.onlyUser }] } : {}),
    },
    orderBy: { openedAt: "desc" },
    take: 300,
  });
  const who = await names(
    prisma,
    rows.flatMap((r) => [r.openedBy, r.closedBy]),
  );
  const out = [];
  for (const r of rows) {
    // Ca đang mở: tính tiền lý thuyết tới lúc này
    const summary =
      r.status === "CLOSED" && r.summary
        ? (r.summary as unknown as ShiftSummary)
        : await computeSummary(prisma, branchId, r);
    out.push({
      id: r.id,
      code: r.code,
      name: shiftName(r.dayIndex, r.businessDay),
      businessDay: r.businessDay,
      status: r.status,
      openedAt: r.openedAt.toISOString(),
      openedBy: who.get(r.openedBy) ?? "",
      closedAt: r.closedAt?.toISOString() ?? null,
      closedBy: r.closedBy ? (who.get(r.closedBy) ?? "") : null,
      openingCash: r.openingCash,
      expectedCash: summary.expectedCash,
      countedCash: r.countedCash,
      difference: r.difference,
      receipts: summary.receipts,
      revenue: summary.revenue,
    });
  }
  return out;
}
