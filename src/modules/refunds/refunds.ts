import { eventMessage } from "@/modules/messages/service";
import { formatVnd as messageMoney } from "@/lib/format";
import { refundStock } from "@/modules/inventory/sales";
import { automatic, header } from "@/modules/inventory/ledger";
import "server-only";
import { reverseEarn } from "@/modules/crm/accounts";
import { prisma, type Tx } from "@/lib/db";
import { badRequest, notFound, ruleViolation } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { formatMoney } from "@/lib/format";
import { newId } from "@/lib/id";
import { toMilli } from "@/lib/quantity";
import { Prisma } from "@/generated/prisma/client";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { getSettings } from "@/modules/settings/settings";
import { getOrder, type OrderView } from "@/modules/orders/queries";
import { publish } from "@/modules/realtime/bus";
import { nextSequence, formatDocCode } from "@/modules/sequences/sequences";
import type { BrowserSlip } from "@/modules/printing/document";
import { refundDoc } from "@/modules/printing/docs";
import { storeInfo } from "@/modules/printing/template-service";
import { counterOutput, openCashDrawer, printAtCounter } from "@/modules/printing/receipt-printer";
import { runIdempotent } from "@/modules/system/idempotency";
import { requireShift } from "@/modules/shifts/lock";
import { shiftName } from "@/modules/shifts/shared";
import { refundAdjustmentLines } from "@/modules/einvoice/mapping";
import { kickCorrections } from "@/modules/einvoice/service";
import { dayRange, today, userNames } from "@/modules/reports/sales";
import { methodUsable } from "@/modules/payments/methods";
import {
  appRefundable,
  notifyAppChanged,
  recordRefundReceivable,
} from "@/modules/app-orders/receivables";
import { calcRefund, payables, RefundError, type RefundBasis } from "./compute";
import {
  refundFilterSchema,
  refundSchema,
  type MethodKind,
  type RefundBasisView,
  type RefundEInvoice,
  type RefundList,
  type RefundRow,
} from "./shared";

// Phiếu hoàn tiền (2.2, KE-HOACH 5.4 "Quy tắc hoàn tiền"): hoàn theo một hóa đơn đã thu đủ, toàn
// bộ hoặc một số món, khoản thu khác; số tiền do phần mềm tính; ghi vào ca đang mở; hóa đơn gốc
// giữ nguyên; kéo theo đúng một yêu cầu điều chỉnh hoặc hủy hóa đơn điện tử.

type Db = Tx | typeof prisma;

function changed(branchId: string, data: Record<string, unknown>) {
  publish({ type: "refund.changed", branchId, data });
}

// ───────────────────────────── Căn cứ tính tiền hoàn ─────────────────────────────

/** Món, khoản thu khác của hóa đơn và tiền khách thực trả cho từng phần (chưa trừ phần đã hoàn). */
function orderBasis(view: OrderView, savedTotal: number): RefundBasis {
  const counted = view.items.filter(
    (i) => i.status !== "CANCELLED" && i.status !== "PENDING_CONFIRM",
  );
  const pay = payables({
    items: counted.map((i) => ({
      id: i.id,
      amount: i.amount,
      taxRateBp: i.taxRateBp,
      children: i.children
        .filter((c) => c.status !== "CANCELLED" && c.status !== "PENDING_CONFIRM")
        .map((c) => ({ amount: c.amount, taxRateBp: c.taxRateBp })),
    })),
    discountShares: view.totals.discountShares,
    surcharges: view.totals.surcharges,
    taxBuckets: view.totals.taxBuckets,
    taxAdded: view.totals.taxAdded > 0,
  });
  return {
    total: savedTotal,
    refundedTotal: 0,
    lines: counted
      .map((i) => ({
        id: i.id,
        name: i.name,
        unit: i.unit,
        byWeight: i.byWeight,
        soldQty: toMilli(i.quantity) - toMilli(i.returnedQty),
        refundedQty: 0,
        payable: pay.items.get(i.id) ?? 0,
        taxRateBp: i.taxRateBp,
      }))
      .filter((l) => l.soldQty > 0),
    surcharges: view.totals.surcharges
      .filter((s) => s.id && s.amount !== 0)
      .map((s) => ({
        id: s.id!,
        name: s.name,
        payable: pay.surcharges.get(s.id!) ?? s.amount,
        taxRateBp: s.taxRateBp,
        refunded: false,
      })),
  };
}

/** Trừ phần đã hoàn ở các phiếu trước. */
async function withRefunded(db: Db, orderId: string, basis: RefundBasis): Promise<RefundBasis> {
  const rows = await db.refund.findMany({
    where: { orderId },
    select: { amount: true, items: true },
  });
  const qty = new Map<string, number>();
  const surcharges = new Set<string>();
  for (const r of rows)
    for (const i of r.items) {
      if (i.kind === "ITEM" && i.orderItemId)
        qty.set(i.orderItemId, (qty.get(i.orderItemId) ?? 0) + toMilli(i.quantity.toString()));
      if (i.kind === "SURCHARGE" && i.orderSurchargeId) surcharges.add(i.orderSurchargeId);
    }
  return {
    ...basis,
    refundedTotal: rows.reduce((s, r) => s + r.amount, 0),
    lines: basis.lines.map((l) => ({ ...l, refundedQty: qty.get(l.id) ?? 0 })),
    surcharges: basis.surcharges.map((s) => ({ ...s, refunded: surcharges.has(s.id) })),
  };
}

async function completedOrder(branchId: string, orderId: string) {
  const row = await prisma.order.findFirst({
    where: { id: orderId, branchId },
    select: { status: true, total: true },
  });
  if (!row) throw notFound("Không tìm thấy hóa đơn");
  if (row.status !== "COMPLETED") throw ruleViolation("Chỉ hoàn tiền hóa đơn đã thu đủ");
  return { view: await getOrder(branchId, orderId), total: row.total };
}

/** Dữ liệu cho hộp thoại hoàn tiền: món còn hoàn được, hình thức, phiếu đã lập. */
export async function refundBasis(branchId: string, orderId: string): Promise<RefundBasisView> {
  const { view, total } = await completedOrder(branchId, orderId);
  const basis = await withRefunded(prisma, orderId, orderBasis(view, total));
  const [allMethods, payments, shift, inv, appLeft] = await Promise.all([
    prisma.paymentMethod.findMany({
      where: { branchId },
      orderBy: { sortOrder: "asc" },
      select: { id: true, kind: true, name: true, active: true },
    }),
    prisma.payment.findMany({
      where: { orderId, voidedAt: null },
      select: { methodId: true, amount: true },
    }),
    prisma.shift.findFirst({ where: { branchId, status: "OPEN" }, select: { id: true } }),
    prisma.eInvoice.findUnique({
      where: { orderId },
      select: { status: true, corrections: { select: { kind: true, status: true } } },
    }),
    view.appOrderCode ? appRefundable(prisma, orderId) : null,
  ]);
  // Đơn từ app: hoàn qua app thì trừ vào số phải nhận, không vượt phần app đã giữ (2.7.3)
  const methods = allMethods.filter(
    (m) => methodUsable(m, view) && (m.kind !== "APP" || !!appLeft),
  );
  const top = [...payments].sort((a, b) => b.amount - a.amount)[0];
  const remaining = basis.total - basis.refundedTotal;
  return {
    ...basis,
    orderId,
    orderCode: view.code,
    remaining,
    methods: methods.map((m) => ({ id: m.id, kind: m.kind as MethodKind, name: m.name })),
    defaultMethodId:
      methods.find((m) => m.id === top?.methodId)?.id ??
      methods.find((m) => m.kind === "CASH")?.id ??
      methods[0]?.id ??
      null,
    shiftOpen: !!shift,
    appRefundable: appLeft,
    einvoice: !inv
      ? null
      : inv.status === "CANCELLED"
        ? "Hóa đơn điện tử đã hủy trước đó, phiếu hoàn không gửi gì thêm."
        : (basis.refundedTotal === 0 && correctionKind(inv, true) === "CANCEL"
            ? "Hóa đơn điện tử: hoàn toàn bộ thì hủy hóa đơn; hoàn một phần thì lập hóa đơn điều chỉnh giảm."
            : "Hóa đơn điện tử: lập hóa đơn điều chỉnh giảm cho phần hoàn.") +
          (["ISSUED", "ADJUSTED", "REPLACED"].includes(inv.status)
            ? ""
            : " Hóa đơn gốc chưa phát hành nên gửi sau khi phát hành xong."),
    refunds: await refundRows(branchId, { orderId }),
  };
}

// ───────────────────────────── Lập phiếu hoàn ─────────────────────────────

/**
 * Hóa đơn điện tử đi kèm (2.2.4): hoàn toàn bộ ngay phiếu đầu thì hủy; hóa đơn đã thay thế, đã
 * điều chỉnh hoặc hoàn một phần thì lập hóa đơn điều chỉnh giảm.
 */
function correctionKind(
  inv: { status: string; corrections: { kind: string; status: string }[] },
  wholeInvoice: boolean,
): "CANCEL" | "ADJUST" {
  const replaced = inv.corrections.some((c) => c.kind === "REPLACE" && c.status !== "FAILED");
  return wholeInvoice && !replaced && inv.status !== "ADJUSTED" && inv.status !== "REPLACED"
    ? "CANCEL"
    : "ADJUST";
}

export async function createRefund(
  actor: AuditActor,
  approvedBy: { id: string; name: string } | null,
  raw: unknown,
  idempotencyKey?: string | null,
) {
  const input = refundSchema.parse(raw);
  const s = await getSettings(actor.branchId);
  const { view, total } = await completedOrder(actor.branchId, input.orderId);
  const base = orderBasis(view, total);

  const result = await runIdempotent(
    idempotencyKey,
    actor,
    "refund.create",
    { input, approvedBy: approvedBy?.id },
    async (tx) => {
      // Khóa hóa đơn: hai máy cùng hoàn một hóa đơn thì máy sau tính trên phần còn lại
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${input.orderId} FOR UPDATE`;
      const shift = await requireShift(tx, actor.branchId, "hoàn tiền");
      const basis = await withRefunded(tx, input.orderId, base);
      let calc;
      try {
        calc = calcRefund(basis, {
          lines: input.lines.map((l) => ({ id: l.id, quantity: Math.round(l.quantity * 1000) })),
          surchargeIds: input.surchargeIds,
        });
      } catch (e) {
        if (e instanceof RefundError) throw ruleViolation(e.message);
        throw e;
      }
      const method = await tx.paymentMethod.findFirst({
        where: { id: input.methodId, branchId: actor.branchId },
      });
      if (!method || !methodUsable(method, view))
        throw badRequest("Hình thức hoàn không còn dùng, chọn lại");
      const code = formatDocCode("PH", await nextSequence(actor.branchId, "PH", "", tx));

      // Hóa đơn điện tử (2.2.4): mỗi phiếu đúng một yêu cầu; hóa đơn đã hủy thì không gửi gì
      const inv = await tx.eInvoice.findUnique({
        where: { orderId: input.orderId },
        include: { corrections: { select: { kind: true, status: true } } },
      });
      let correctionId: string | null = null;
      if (inv && inv.status !== "CANCELLED") {
        const kind = correctionKind(inv, calc.wholeInvoice);
        const lines =
          kind === "ADJUST"
            ? refundAdjustmentLines(
                calc.items.map((i) => ({ ...i, quantity: i.quantity / 1000 })),
                view.totals.tax,
              )
            : null;
        const c = await tx.eInvoiceCorrection.create({
          data: {
            branchId: actor.branchId,
            einvoiceId: inv.id,
            kind,
            reason: `Hoàn tiền ${code}: ${input.reason}`.slice(0, 255),
            lines: lines ? (lines as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
            createdBy: actor.userId!,
            approvedBy: approvedBy?.id ?? null,
          },
        });
        correctionId = c.id;
      }

      const day = businessDay(new Date(), s["day.cutoff"], s["day.timezone"]);
      const refund = await tx.refund.create({
        data: {
          branchId: actor.branchId,
          code,
          orderId: input.orderId,
          shiftId: shift.id,
          businessDay: day,
          methodId: method.id,
          kind: method.kind,
          methodName: method.name,
          amount: calc.amount,
          full: calc.full,
          restock: input.restock,
          reason: input.reason,
          einvoiceCorrectionId: correctionId,
          createdBy: actor.userId!,
          approvedBy: approvedBy?.id ?? null,
          items: {
            create: calc.items.map((i) => ({
              kind: i.kind,
              orderItemId: i.kind === "ITEM" ? i.id : null,
              orderSurchargeId: i.kind === "SURCHARGE" ? i.id : null,
              name: i.name.slice(0, 200),
              unit: i.unit.slice(0, 20),
              quantity: new Prisma.Decimal(i.quantity).div(1000),
              amount: i.amount,
              taxRateBp: i.taxRateBp,
            })),
          },
        },
      });
      const h = header(actor, day);
      await automatic(tx, h, method.kind, -calc.amount, "REFUND", refund.id, "Hoàn tiền " + code);
      if (input.restock)
        await refundStock(
          tx,
          h,
          input.orderId,
          refund.id,
          code,
          calc.items.filter((i) => i.kind === "ITEM"),
        );
      await reverseEarn(tx, actor, input.orderId);
      if (method.kind === "APP")
        await recordRefundReceivable(tx, {
          orderId: input.orderId,
          refundId: refund.id,
          amount: calc.amount,
          businessDay: day,
        });
      await eventMessage(tx, actor.branchId, "REFUND", refund.id, {
        mã: code,
        tiền: messageMoney(calc.amount),
      });
      await writeAudit(tx, actor, {
        action: "refund.create",
        entityType: "order",
        entityId: input.orderId,
        entityLabel: `Phiếu hoàn ${code} · Đơn ${view.code}`,
        after: {
          so_tien: calc.amount,
          hinh_thuc: method.name,
          mon: calc.items.map((i) =>
            i.kind === "ITEM" ? `${i.quantity / 1000} ${i.name}` : `${i.name} ${i.amount}`,
          ),
          ...(calc.full ? { da_hoan_het: true } : {}),
        },
        reason: input.reason,
        approvedBy,
        sensitive: true,
      });
      return {
        id: refund.id,
        code,
        amount: calc.amount,
        kind: method.kind,
        shiftId: shift.id,
        einvoiceId: inv?.id ?? null,
        correctionId,
      };
    },
  );

  // In phiếu (tiền mặt thì mở két); lỗi máy in không làm mất phiếu
  let printError: string | null = null;
  let slip: BrowserSlip | null = null;
  try {
    if (input.print ?? true)
      slip = (await printRefund(actor.branchId, result.id, `print:refund:${result.id}`)).slip;
    else if (result.kind === "CASH")
      await openCashDrawer(actor.branchId, `drawer:refund:${result.id}`);
  } catch (e) {
    printError = e instanceof Error ? e.message : String(e);
  }
  if (result.einvoiceId) {
    await kickCorrections(actor.branchId, result.einvoiceId);
    publish({
      type: "einvoice.changed",
      branchId: actor.branchId,
      data: { id: result.einvoiceId },
    });
  }
  publish({ type: "shift.changed", branchId: actor.branchId, data: { shiftId: result.shiftId } });
  changed(actor.branchId, { id: result.id, orderId: input.orderId });
  if (result.kind === "APP") notifyAppChanged(actor.branchId);
  return {
    id: result.id,
    code: result.code,
    amount: result.amount,
    message: `Đã lập ${result.code}, hoàn ${formatMoney(result.amount)}đ`,
    printError,
    slip,
  };
}

// ───────────────────────────── In phiếu hoàn ─────────────────────────────

async function printRefund(branchId: string, id: string, dedupeKey: string, reprint = false) {
  const out = await counterOutput(branchId);
  const r = await prisma.refund.findUniqueOrThrow({
    where: { id },
    include: {
      items: true,
      order: { select: { code: true, completedAt: true } },
      shift: { select: { dayIndex: true, businessDay: true } },
    },
  });
  const who = await userNames([r.createdBy, r.approvedBy]);
  const doc = refundDoc(
    {
      code: r.code,
      at: r.createdAt.toISOString(),
      shift: shiftName(r.shift.dayIndex, r.shift.businessDay),
      by: who.get(r.createdBy) ?? "",
      approvedBy: r.approvedBy ? (who.get(r.approvedBy) ?? null) : null,
      orderCode: r.order.code,
      orderAt: r.order.completedAt?.toISOString() ?? null,
      items: r.items.map((i) => ({
        kind: i.kind,
        name: i.name,
        unit: i.unit,
        quantity: Number(i.quantity),
        amount: i.amount,
      })),
      amount: r.amount,
      method: r.methodName,
      reason: r.reason,
      reprint,
    },
    await storeInfo(branchId),
  );
  return printAtCounter(out, {
    branchId,
    doc,
    openDrawer: !reprint && r.kind === "CASH",
    dedupeKey,
  });
}

/** In lại phiếu hoàn: có chữ "IN LẠI", không mở két; ghi nhật ký. */
export async function reprintRefund(actor: AuditActor, id: string, onlyUser?: string) {
  const r = await prisma.refund.findFirst({
    where: { id, branchId: actor.branchId, ...(onlyUser ? { createdBy: onlyUser } : {}) },
  });
  if (!r) throw notFound("Không tìm thấy phiếu hoàn");
  const out = await printRefund(actor.branchId, id, `print:refund:${id}:${newId()}`, true);
  await prisma.refund.update({ where: { id }, data: { printCount: { increment: 1 } } });
  await writeAudit(prisma, actor, {
    action: "refund.reprint",
    entityType: "order",
    entityId: r.orderId,
    entityLabel: `Phiếu hoàn ${r.code}`,
  });
  return out;
}

// ───────────────────────────── Danh sách phiếu hoàn ─────────────────────────────

const KIND_TEXT = { ADJUST: "điều chỉnh", CANCEL: "hủy" } as const;

function einvoiceOf(
  c: { kind: string; status: string; error: string | null } | null,
): RefundEInvoice {
  if (!c) return { state: "none", kind: null, label: "—", error: null };
  const kind = c.kind === "CANCEL" ? "CANCEL" : "ADJUST";
  const what = KIND_TEXT[kind];
  switch (c.status) {
    case "ISSUED":
      return { state: "done", kind, label: `Đã ${what} HĐĐT`, error: null };
    case "SENDING":
      return { state: "sending", kind, label: `Đang gửi ${what} HĐĐT`, error: null };
    case "FAILED":
      return { state: "failed", kind, label: `Lỗi ${what} HĐĐT`, error: c.error };
    default:
      return { state: "waiting", kind, label: `Chờ ${what} HĐĐT`, error: c.error };
  }
}

async function refundRows(
  branchId: string | string[],
  where: Prisma.RefundWhereInput,
): Promise<RefundRow[]> {
  const rows = await prisma.refund.findMany({
    where: { branchId: typeof branchId === "string" ? branchId : { in: branchId }, ...where },
    include: {
      items: { orderBy: { id: "asc" } },
      order: { select: { code: true, total: true } },
      shift: { select: { dayIndex: true, businessDay: true } },
      einvoiceCorrection: { select: { kind: true, status: true, error: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const who = await userNames(rows.flatMap((r) => [r.createdBy, r.approvedBy]));
  return rows.map((r) => {
    const items = r.items.map((i) => ({
      kind: i.kind,
      name: i.name,
      unit: i.unit,
      quantity: Number(i.quantity),
      amount: i.amount,
    }));
    return {
      id: r.id,
      branchId: r.branchId,
      code: r.code,
      orderId: r.orderId,
      orderCode: r.order.code,
      at: r.createdAt.toISOString(),
      businessDay: r.businessDay,
      shift: shiftName(r.shift.dayIndex, r.shift.businessDay),
      summary:
        r.full && r.amount === r.order.total
          ? "Toàn bộ đơn"
          : items
              .filter((i) => i.kind !== "ROUNDING")
              .map((i) =>
                i.kind === "ITEM"
                  ? `${Number.isInteger(i.quantity) ? i.quantity : `${i.quantity.toLocaleString("vi-VN")} ${i.unit}`} ${i.name}`
                  : i.name,
              )
              .join(", "),
      items,
      amount: r.amount,
      kind: r.kind as MethodKind,
      method: r.methodName,
      by: who.get(r.createdBy) ?? "",
      approvedBy: r.approvedBy ? (who.get(r.approvedBy) ?? null) : null,
      reason: r.reason,
      einvoice: einvoiceOf(r.einvoiceCorrection),
      printCount: r.printCount,
    };
  });
}

/** Các phiếu hoàn của một hóa đơn (chi tiết hóa đơn). */
export function orderRefunds(branchId: string, orderId: string) {
  return refundRows(branchId, { orderId });
}

/** Số phiếu đọc chi tiết mỗi lượt khi xuất Excel, để một câu lệnh không quá dài. */
const DETAIL_BATCH = 1000;

/** Phạm vi đọc ở một chi nhánh. `onlyUser`: người chỉ xem phiếu mình lập ở nơi đó. */
export interface RefundScope {
  branchId: string;
  onlyUser?: string;
}

/** Phiếu hoàn khớp bộ lọc của một chi nhánh, doanh thu cùng kỳ và những người đã duyệt ở nơi đó. */
async function matching(
  scope: RefundScope,
  f: { q?: string; approver?: string },
  from: string,
  to: string,
) {
  const { branchId } = scope;
  const where: Prisma.RefundWhereInput = {
    branchId,
    businessDay: { gte: from, lte: to },
    ...(scope.onlyUser ? { createdBy: scope.onlyUser } : {}),
  };
  const filtered: Prisma.RefundWhereInput = {
    ...where,
    ...(f.approver ? { approvedBy: f.approver } : {}),
    ...(f.q ? { OR: [{ code: { contains: f.q } }, { order: { code: { contains: f.q } } }] } : {}),
  };
  const { start, end } = await dayRange(branchId, from, to);
  const [found, einvoicePending, revenue, approvers] = await Promise.all([
    prisma.refund.findMany({
      where: filtered,
      select: { id: true, amount: true, createdAt: true },
    }),
    prisma.refund.count({
      where: { AND: [filtered, { einvoiceCorrection: { status: { not: "ISSUED" } } }] },
    }),
    prisma.order.aggregate({
      where: { branchId, status: "COMPLETED", completedAt: { gte: start, lt: end } },
      _sum: { total: true },
    }),
    prisma.refund.findMany({
      where: { ...where, approvedBy: { not: null } },
      select: { approvedBy: true },
      distinct: ["approvedBy"],
    }),
  ]);
  return {
    found,
    einvoicePending,
    revenue: revenue._sum.total ?? 0,
    approverIds: approvers.map((x) => x.approvedBy),
  };
}

/**
 * Danh sách phiếu hoàn theo kỳ (ngày bán hàng lúc lập phiếu), kèm tổng và tỷ lệ trên doanh thu. Đếm và cộng
 * trên mọi phiếu của kỳ; chi tiết chỉ đọc cho phần đang xem, hoặc tất cả khi xuất Excel (`all`).
 */
export function listRefunds(
  branchId: string,
  raw: unknown,
  opts: { onlyUser?: string; all?: boolean } = {},
): Promise<RefundList> {
  return listRefundsIn([{ branchId, onlyUser: opts.onlyUser }], raw, { all: opts.all });
}

/**
 * Danh sách phiếu hoàn của một hoặc nhiều chi nhánh (trang Quản lý xem gộp, quyết định 146): mỗi nơi đếm, cộng
 * và lấy doanh thu theo giờ cắt ngày của chính nó rồi mới gộp; lật trang chạy trên danh sách đã gộp.
 */
export async function listRefundsIn(
  scopes: RefundScope[],
  raw: unknown,
  opts: { all?: boolean } = {},
): Promise<RefundList> {
  const f = refundFilterSchema.parse(raw);
  // Chưa chọn kỳ thì lấy tháng của ngày bán hàng mới nhất trong các chi nhánh đang xem
  const day = (await Promise.all(scopes.map((s) => today(s.branchId)))).sort().at(-1)!;
  const a = f.from ?? f.to ?? `${day.slice(0, 8)}01`;
  const b = f.to ?? (f.from ? a : day);
  const [from, to] = a <= b ? [a, b] : [b, a];
  const parts = await Promise.all(scopes.map((s) => matching(s, f, from, to)));
  const found = parts
    .flatMap((p) => p.found)
    .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || y.id.localeCompare(x.id));
  const shown = opts.all ? found : found.slice(f.offset, f.offset + f.limit);
  const branchIds = scopes.map((s) => s.branchId);
  const rows: RefundRow[] = [];
  for (let i = 0; i < shown.length; i += DETAIL_BATCH) {
    const ids = shown.slice(i, i + DETAIL_BATCH).map((r) => r.id);
    rows.push(...(await refundRows(branchIds, { id: { in: ids } })));
  }
  const revenue = parts.reduce((s, p) => s + p.revenue, 0);
  const amount = found.reduce((s, r) => s + r.amount, 0);
  const names = await userNames(parts.flatMap((p) => p.approverIds));
  return {
    from,
    to,
    today: day,
    rows,
    approvers: [...names].map(([id, name]) => ({ id, name })),
    stats: {
      amount,
      count: found.length,
      revenue,
      rateBp: revenue > 0 ? Math.round((amount * 10000) / revenue) : null,
      einvoicePending: parts.reduce((s, p) => s + p.einvoicePending, 0),
    },
  };
}
