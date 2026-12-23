import { closePaymentRequest } from "@/modules/payments/request-state";
import { depositRelations, depositSummary } from "./deposit";
import { splitShares } from "@/modules/payments/split";
import { foreignInput, convertCash } from "@/modules/extensions/exchange";
import { requireStopped } from "@/modules/extensions/session";
import { eventMessage } from "@/modules/messages/service";
import { formatVnd } from "@/lib/format";
import { invoiceLink, buyerForOrder, saveBuyerDraft } from "@/modules/guest/forms";
import { queueSale } from "@/modules/inventory/sales";
import { automatic, header, reverseEntry } from "@/modules/inventory/ledger";
import "server-only";
import {
  applyTender,
  tenderMethod,
  tenderSchema,
  reverseTender,
  earn,
} from "@/modules/crm/accounts";
import { reserveBenefits } from "@/modules/crm/promotions";
import { settleReservation } from "@/modules/crm/reservations";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, notFound, ruleViolation } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { formatMoney } from "@/lib/format";
import { newId } from "@/lib/id";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { getSettings } from "@/modules/settings/settings";
import { counterOutput, openCashDrawer, printAtCounter } from "@/modules/printing/receipt-printer";
import type { BrowserSlip } from "@/modules/printing/document";
import { billDoc, type BillData } from "@/modules/printing/docs";
import { getTemplateOptions, storeInfo } from "@/modules/printing/template-service";
import { lockOrder, notify, sendDraftsInTx } from "@/modules/orders/orders";
import { queueKitchenPrint } from "@/modules/orders/kitchen";
import { getOrder } from "@/modules/orders/queries";
import { billDataFromView } from "@/modules/orders/bill";
import { runIdempotent } from "@/modules/system/idempotency";
import { requireShift } from "@/modules/shifts/lock";
import { methodUsable, terminalsOf } from "./methods";
import { transferTarget } from "./transfer";
import { transferMemo } from "./memo";
import { buildVietQr, transferContent } from "./vietqr";
import { publish } from "@/modules/realtime/bus";
import { CARD_TYPES, paymentLabel } from "./labels";
import { buyerSchema, type Buyer } from "@/modules/einvoice/buyer";
import { queueEInvoice } from "@/modules/einvoice/service";
import { notifyAppChanged, recordOrderReceivable } from "@/modules/app-orders/receivables";

export { paymentLabel };

// Thu tiền (1B.3, KE-HOACH 5.4, 5.5): mỗi lần thu lưu ngay vào đơn; thu đủ thì đơn hoàn tất, bàn trống,
// đơn khóa lại, tạo bản ghi hóa đơn điện tử "chờ gửi", in hóa đơn, mở két.
// Mọi lệnh mang số phiên bản đơn và mã chống trùng: bấm hai lần chỉ tạo một khoản thu (T1B.10).

const FULL_CARD_NUMBER = /\d[\d\s-]{11,22}\d/;
const noCardNumber = (v: string | null | undefined) =>
  !v || !FULL_CARD_NUMBER.test(v) || v.replace(/\D/g, "").length < 12;

/** Thông tin xuất hóa đơn công ty (1B.3.9), tùy chọn. Mã số thuế cá nhân là số định danh 12 số. */
export { buyerSchema, type Buyer };

const finishFields = {
  buyer: buyerSchema.nullable().optional(),
  clearBuyerDraft: z.boolean().optional(),
  print: z.boolean().optional(), // in hóa đơn khi thu đủ; bỏ trống thì theo cài đặt
  openDrawer: z.boolean().optional(), // mở két khi có tiền mặt; bỏ trống thì theo cài đặt
};

export const collectSchema = z
  .object({
    methodId: z.string().length(26).optional(),
    crm: tenderSchema.optional(),
    amount: z.number().int().positive("Số tiền phải lớn hơn 0").max(10_000_000_000),
    foreign: foreignInput.optional(),
    received: z.number().int().positive().max(10_000_000_000).nullable().optional(),
    reference: z.string().trim().max(100).nullable().optional(),
    cardType: z.enum(CARD_TYPES).nullable().optional(),
    approvalCode: z.string().trim().max(20).nullable().optional(),
    cardLast4: z
      .union([z.literal(""), z.string().regex(/^\d{4}$/, "Chỉ nhập 4 số cuối của thẻ")])
      .nullable()
      .optional(),
    terminal: z.string().trim().max(100).nullable().optional(),
    split: z
      .object({ index: z.number().int().min(1).max(50), count: z.number().int().min(2).max(50) })
      .refine((s) => s.index <= s.count, "Người trả vượt quá số người chia")
      .nullable()
      .optional(),
    creditId: z.string().length(26).optional(), // khoản tiền đã về mà thu ngân đang ghi thu (5.6.8)
    ...finishFields,
  })
  .refine((v) => noCardNumber(v.reference) && noCardNumber(v.approvalCode), {
    message: "Không nhập số thẻ đầy đủ. Chỉ ghi mã chuẩn chi và 4 số cuối.",
  });
export type CollectInput = z.input<typeof collectSchema>;

export const completeSchema = z.object(finishFields);
export const voidSchema = z.object({
  reason: z.string().trim().min(1, "Phải nhập lý do hủy khoản thu").max(255),
});

/** Món còn chặn thu tiền: chờ cân (chưa biết giá), khách gọi qua QR chưa xác nhận. */
async function assertPayable(tx: Tx, orderId: string) {
  const items = await tx.orderItem.findMany({
    where: { orderId, parentId: null, status: { not: "CANCELLED" } },
    select: { name: true, pendingWeight: true, status: true },
  });
  if (items.filter((i) => i.status !== "PENDING_CONFIRM").length === 0)
    throw ruleViolation("Đơn chưa có món nào để thu tiền");
  const weight = items.filter((i) => i.pendingWeight).map((i) => i.name);
  if (weight.length) throw ruleViolation(`Còn món chưa nhập cân: ${weight.join(", ")}`);
  const qr = items.filter((i) => i.status === "PENDING_CONFIRM").length;
  if (qr) throw ruleViolation(`Còn ${qr} món khách gọi qua QR chưa xác nhận`);
}

/**
 * Đóng đơn khi đã thu đủ (1B.3.11): hoàn tất, trả bàn, tạo hóa đơn điện tử chờ gửi (1B.3.12).
 * Chạy trong giao dịch của lần thu cuối cùng.
 */
async function completeInTx(
  tx: Tx,
  actor: AuditActor,
  order: Awaited<ReturnType<typeof lockOrder>>,
  buyer: Buyer | null | undefined,
  shiftId: string,
) {
  const now = new Date();
  // Hóa đơn thuộc ca thu đủ tiền (1B.4.2): báo cáo ca đếm số hóa đơn, doanh thu theo cột này
  await tx.order.update({
    where: { id: order.id },
    data: { status: "COMPLETED", paymentStatus: "PAID", completedAt: now, shiftId },
  });
  await tx.orderTable.updateMany({
    where: { orderId: order.id, releasedAt: null },
    data: { releasedAt: now },
  });
  // Đơn app: ghi số phải nhận từ app sau chiết khấu và phí (2.7.3)
  await closePaymentRequest(tx, order.id, "PAID");
  await settleReservation(tx, actor, order, shiftId);
  await earn(tx, actor, order);
  await eventMessage(
    tx,
    actor.branchId,
    "SALE",
    order.id,
    { mã: order.code, tiền: formatVnd(order.total) },
    order.customerId,
  );
  await recordOrderReceivable(tx, order);
  await queueSale(tx, actor, order);
  buyer = await buyerForOrder(tx, actor.branchId, order.id, buyer);
  const einvoice = await tx.eInvoice.upsert({
    where: { orderId: order.id },
    create: {
      branchId: order.branchId,
      orderId: order.id,
      status: "PENDING",
      buyerTaxCode: buyer?.taxCode ?? null,
      buyerCompany: buyer?.company ?? null,
      buyerAddress: buyer?.address || null,
      buyerEmail: buyer?.email || null,
      buyerName: buyer?.buyerName || null,
    },
    update: {},
  });
  // Tự phát hành qua hàng đợi khi đã bật (2.1.3); chưa bật thì hóa đơn giữ "chờ gửi"
  if ((await getSettings(order.branchId))["einvoice.provider"] !== "off")
    await queueEInvoice(order.branchId, einvoice.id, `Hóa đơn ${order.code}`, tx);
  await writeAudit(tx, actor, {
    action: "order.complete",
    entityType: "order",
    entityId: order.id,
    entityLabel: `Đơn ${order.code}`,
    after: {
      tong: order.total,
      hoa_don_cong_ty: buyer ? `${buyer.company} · MST ${buyer.taxCode}` : "Không",
    },
  });
}

export interface CollectResult {
  version: number;
  paymentId: string;
  completed: boolean;
  paidTotal: number;
  remaining: number;
  change: number;
  hasCash: boolean;
  ticketIds: string[];
  appOrder: boolean; // đơn từ app: báo trang đối soát tải lại
}

// Chạy sau khi khóa đơn. Tiền đã vào quỹ lúc đặt bàn, ở đây chỉ phân bổ vào hóa đơn.
async function applyBookingDeposit(
  tx: Tx,
  actor: AuditActor,
  order: Awaited<ReturnType<typeof lockOrder>>,
  shiftId: string,
  paidDay: string,
  manualAmount?: number,
) {
  if (!order.customerId && manualAmount === undefined) return 0;
  const state = await tx.order.findUniqueOrThrow({
    where: { id: order.id },
    select: depositRelations,
  });
  const { pending } = depositSummary({ ...state, total: order.total, paidTotal: order.paidTotal });
  const balance = order.total - order.paidTotal;
  const amount = Math.min(balance, pending);
  // Máy thu ngân phiên bản cũ có thể vẫn gửi một khoản DEPOSIT riêng.
  if (manualAmount !== undefined) {
    if (manualAmount !== amount) throw ruleViolation("Số tiền cọc không khớp với đơn");
    return 0;
  }
  if (amount <= 0) return 0;
  const tender = { kind: "DEPOSIT" } as const;
  const method = await tenderMethod(tx, order, tender);
  const payment = await tx.payment.create({
    data: {
      branchId: actor.branchId,
      orderId: order.id,
      methodId: method.id,
      kind: method.kind,
      methodName: method.name,
      amount,
      shiftId,
      businessDay: paidDay,
      createdBy: actor.userId,
    },
  });
  await applyTender(tx, actor, order, payment, tender);
  await writeAudit(tx, actor, {
    action: "payment.collect",
    entityType: "order",
    entityId: order.id,
    entityLabel: `Đơn ${order.code}`,
    after: {
      hinh_thuc: paymentLabel(payment),
      so_tien: amount,
      tu_dong: true,
      con_phai_thu: balance - amount,
    },
  });
  return amount;
}

/** Thu một khoản (1B.3.4): tiền mặt, chuyển khoản, thẻ, app; thu đủ thì tự hoàn tất đơn. */
export async function collectPayment(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: CollectInput,
  idempotencyKey?: string | null,
  incoming?: { id: string; automatic: boolean },
) {
  const { creditId, ...input } = collectSchema.parse(raw);
  const credit = incoming ?? (creditId ? { id: creditId, automatic: false } : undefined);
  const settings = await getSettings(actor.branchId);
  const result = await runIdempotent<CollectResult>(
    idempotencyKey,
    actor,
    "payment.collect",
    { orderId, version, input, ...(credit ? { credit } : {}) },
    async (tx) => {
      const order = await lockOrder(tx, actor.branchId, orderId, version);
      await requireStopped(tx, orderId);
      // Chưa mở ca thì không thu tiền; mọi khoản thu gắn với ca đang mở (KE-HOACH 5.4)
      const shift = await requireShift(tx, actor.branchId);
      await assertPayable(tx, orderId);
      await reserveBenefits(tx, order);
      if (Boolean(input.crm) === Boolean(input.methodId))
        throw badRequest("Chọn đúng một hình thức thanh toán");
      const method = input.crm
        ? await tenderMethod(tx, order, input.crm)
        : await tx.paymentMethod.findFirst({
            where: { id: input.methodId, branchId: actor.branchId },
          });
      if (method?.kind === "APP" && !order.appOrderCode)
        throw ruleViolation(`“${method.name}” chỉ dùng cho đơn từ app giao đồ ăn`);
      if (!method || (!input.crm && !methodUsable(method, order)))
        throw badRequest("Hình thức thanh toán này đang ngừng dùng");

      const paidDay = businessDay(new Date(), settings["day.cutoff"], settings["day.timezone"]);
      const deposit = await applyBookingDeposit(
        tx,
        actor,
        order,
        shift.id,
        paidDay,
        input.crm?.kind === "DEPOSIT" ? input.amount : undefined,
      );
      const remaining = order.total - order.paidTotal - deposit;
      if (credit) {
        // Máy chỉ tự ghi khi khớp đủ. Thu ngân ghi được khoản thiếu, hoặc phần còn phải thu của khoản thừa.
        const money = await tx.bankCredit.findFirst({
          where: { branchId: actor.branchId, id: credit.id, paymentId: null },
        });
        if (!money) throw ruleViolation("Báo có đã xử lý hoặc không còn khớp");
        const expected = credit.automatic ? remaining : Math.min(money.amount, remaining);
        if (
          method.kind !== "BANK" ||
          order.appOrderCode ||
          input.amount !== expected ||
          (credit.automatic && money.amount !== remaining)
        )
          throw ruleViolation("Báo có không khớp số tiền còn phải thu");
        if (
          credit.automatic &&
          ((await tx.orderItem.count({
            where: { orderId, status: { in: ["DRAFT", "PENDING_CONFIRM"] } },
          })) ||
            (await tx.qrOrderRequest.count({
              where: {
                branchId: actor.branchId,
                orderId,
                status: "PENDING",
                expiresAt: { gt: new Date() },
              },
            })))
        )
          throw ruleViolation("Còn món chưa xác nhận, cần kiểm tra tại quầy");
      }
      if (remaining <= 0) throw ruleViolation("Đơn đã thu đủ tiền. Bấm Hoàn tất để đóng đơn.");
      if (input.amount > remaining)
        throw badRequest(`Số tiền lớn hơn số còn phải thu (${formatMoney(remaining)}đ)`);

      // Chỉ tiền mặt có tiền thừa (KE-HOACH 5.4)
      let received: number | null = null;
      let change = 0;
      const fx = input.foreign
        ? await convertCash(tx, actor.branchId, paidDay, input.foreign)
        : null;
      if (
        fx &&
        (method.kind !== "CASH" ||
          input.crm ||
          credit ||
          input.received != null ||
          (!input.split && input.amount !== Math.min(remaining, fx.received)))
      )
        throw badRequest("Kiểm tra số tiền quy đổi và phương thức thu");
      if (input.split) {
        const { index, count } = input.split;
        const parts = await tx.payment.findMany({
          where: { orderId, voidedAt: null },
          select: { amount: true, splitIndex: true, splitCount: true },
        });
        const base =
          order.total - parts.filter((p) => !p.splitCount).reduce((s, p) => s + p.amount, 0);
        const expected = splitShares(base, count)[index - 1];
        if (
          !expected ||
          parts.some((p) => p.splitIndex === index || (p.splitCount && p.splitCount !== count)) ||
          input.amount !== Math.min(expected, remaining)
        )
          throw badRequest("Kiểm tra lại phần thanh toán đã chia");
      }
      if (method.kind === "CASH") {
        received = fx?.received ?? input.received ?? input.amount;
        if (received < input.amount) throw badRequest("Tiền khách đưa ít hơn số tiền thu");
        change = received - input.amount;
      } else if (input.received != null) {
        throw badRequest("Chỉ tiền mặt mới có tiền khách đưa và tiền thừa");
      }

      // Thẻ (1B.3.15): máy POS, loại thẻ, mã chuẩn chi; 4 số cuối tùy chọn, không bao giờ lưu số thẻ
      let reference = input.reference?.trim() || null;
      if (method.kind === "CARD") {
        const terminals = terminalsOf(method.config);
        if (terminals.length && !terminals.includes(input.terminal ?? ""))
          throw badRequest("Chọn máy POS đã quẹt thẻ");
        if (!input.cardType) throw badRequest("Chọn loại thẻ");
        const code = input.approvalCode?.trim() ?? "";
        if (!/^[A-Za-z0-9]{4,12}$/.test(code))
          throw badRequest("Mã chuẩn chi in trên phiếu máy POS, từ 4 đến 12 chữ hoặc số");
        reference = code.toUpperCase();
      }
      if (method.kind === "BANK") reference = reference ?? transferContent(order.code);
      if (method.kind === "APP") reference = order.appOrderCode;

      // Thu tiền thì tự gửi bếp món chưa gửi, nên đơn mang về trả trước vào bếp sau khi thu (1B.3.14)
      let ticketIds: string[] = [];
      if (settings["order.autoSendOnPayment"])
        ticketIds = (await sendDraftsInTx(tx, actor, order)).ticketIds;
      const completing = input.amount === remaining;
      if (completing) {
        const drafts = await tx.orderItem.count({
          where: { orderId, status: "DRAFT", parentId: null },
        });
        if (drafts)
          throw ruleViolation(
            settings["kitchen.screenEnabled"]
              ? `Còn ${drafts} món chưa gửi bếp. Gửi bếp trước khi thu đủ tiền.`
              : `Còn ${drafts} món nháp. Chọn “Chốt món” trước khi thu đủ tiền.`,
          );
      }

      const payment = await tx.payment.create({
        data: {
          branchId: actor.branchId,
          orderId,
          methodId: method.id,
          kind: method.kind,
          methodName: method.name,
          amount: input.amount,
          received,
          change: method.kind === "CASH" ? change : null,
          reference,
          cardType: method.kind === "CARD" ? input.cardType : null,
          cardLast4: method.kind === "CARD" ? input.cardLast4 || null : null,
          terminal: method.kind === "CARD" ? input.terminal || null : null,
          splitIndex: input.split?.index ?? null,
          splitCount: input.split?.count ?? null,
          shiftId: shift.id,
          businessDay: paidDay,
          ...fx?.fields,
          createdBy: actor.userId,
        },
      });
      if (credit) {
        const link = await tx.bankCredit.updateMany({
          where: {
            branchId: actor.branchId,
            id: credit.id,
            paymentId: null,
            ...(credit.automatic
              ? { orderId, status: "MATCHED" }
              : { status: { in: ["MATCHED", "UNMATCHED"] } }),
          },
          data: {
            paymentId: payment.id,
            status: "PAID",
            orderId,
            applied: input.amount,
            note: null,
            handledBy: credit.automatic ? null : actor.userId,
            handledAt: new Date(),
          },
        });
        if (link.count !== 1) throw ruleViolation("Báo có đã xử lý hoặc không còn khớp");
      }
      await automatic(
        tx,
        header(actor, payment.businessDay),
        payment.kind,
        payment.amount,
        "SALE",
        payment.id,
        "Bán hàng " + order.code,
      );
      if (input.crm) await applyTender(tx, actor, order, payment, input.crm);
      const paidTotal = order.paidTotal + deposit + input.amount;
      await tx.order.update({
        where: { id: orderId },
        data: { paidTotal, paymentStatus: completing ? "PAID" : "PARTIAL" },
      });
      await writeAudit(tx, actor, {
        action: "payment.collect",
        entityType: "order",
        entityId: orderId,
        entityLabel: `Đơn ${order.code}`,
        after: {
          hinh_thuc: paymentLabel(payment),
          so_tien: input.amount,
          ...(fx ? { ngoai_te: input.foreign, ty_gia: fx.fields.exchangeRate.toString() } : {}),
          ...(received != null ? { khach_dua: received, tien_thua: change } : {}),
          ...(reference ? { tham_chieu: reference } : {}),
          ...(input.split ? { chia_deu: `người ${input.split.index}/${input.split.count}` } : {}),
          con_phai_thu: remaining - input.amount,
        },
      });
      if (input.clearBuyerDraft) await saveBuyerDraft(tx, actor.branchId, orderId, null);
      if (completing) await completeInTx(tx, actor, order, input.buyer, shift.id);
      else if (input.buyer) await saveBuyerDraft(tx, actor.branchId, orderId, input.buyer);
      const hasCash =
        method.kind === "CASH" ||
        (completing &&
          (await tx.payment.count({ where: { orderId, kind: "CASH", voidedAt: null } })) > 0);
      return {
        version: order.version,
        paymentId: payment.id,
        completed: completing,
        paidTotal,
        remaining: remaining - input.amount,
        change,
        hasCash,
        ticketIds,
        appOrder: !!order.appOrderCode,
      };
    },
  );
  // Báo trước khi in để màn thanh toán đang mở đơn này hiện ngay "đã nhận tiền"
  if (credit)
    publish({
      type: "credit.changed",
      branchId: actor.branchId,
      data: { orderId, paid: true, completed: result.completed },
    });
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  const after = await afterPayment(actor, orderId, result, input, settings, result.hasCash);
  notify(actor.branchId, orderId, result.version, true);
  if (result.completed && result.appOrder) notifyAppChanged(actor.branchId);
  return { ...result, ...after };
}

/** Sau khi thu: in hóa đơn khi đủ tiền, mở két khi có tiền mặt. Lỗi máy in không làm hỏng khoản thu. */
async function afterPayment(
  actor: AuditActor,
  orderId: string,
  r: { completed: boolean; paymentId: string },
  input: { print?: boolean; openDrawer?: boolean },
  settings: Awaited<ReturnType<typeof getSettings>>,
  hasCash: boolean,
): Promise<{ printError: string | null; slip: BrowserSlip | null }> {
  const drawer = hasCash && (input.openDrawer ?? settings["payment.openDrawerOnCash"]);
  const print = r.completed && (input.print ?? settings["receipt.autoPrint"]);
  try {
    let slip: BrowserSlip | null = null;
    if (print) {
      const out = await printReceipt(actor.branchId, orderId, {
        openDrawer: drawer,
        dedupeKey: `print:receipt:${orderId}`,
      });
      slip = out.slip;
    } else if (drawer) {
      await openCashDrawer(actor.branchId, `drawer:${r.paymentId}`);
    }
    return { printError: null, slip };
  } catch (e) {
    return { printError: e instanceof Error ? e.message : String(e), slip: null };
  }
}

/** Đơn đã thu đủ mà chưa đóng (tổng giảm bằng đúng số đã thu, hoặc đơn 0 đồng): hoàn tất. */
export async function completeOrder(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: z.input<typeof completeSchema>,
  idempotencyKey?: string | null,
) {
  const input = completeSchema.parse(raw);
  const settings = await getSettings(actor.branchId);
  const result = await runIdempotent(
    idempotencyKey,
    actor,
    "order.complete",
    { orderId, version, input },
    async (tx) => {
      const order = await lockOrder(tx, actor.branchId, orderId, version);
      await requireStopped(tx, orderId);
      const shift = await requireShift(tx, actor.branchId);
      await assertPayable(tx, orderId);
      await reserveBenefits(tx, order);
      const paidDay = businessDay(new Date(), settings["day.cutoff"], settings["day.timezone"]);
      const deposit = await applyBookingDeposit(tx, actor, order, shift.id, paidDay);
      const remaining = order.total - order.paidTotal - deposit;
      if (remaining > 0) throw ruleViolation(`Còn phải thu ${formatMoney(remaining)}đ`);
      if (deposit)
        await tx.order.update({ where: { id: orderId }, data: { paidTotal: order.total } });
      let ticketIds: string[] = [];
      if (settings["order.autoSendOnPayment"])
        ticketIds = (await sendDraftsInTx(tx, actor, order)).ticketIds;
      const drafts = await tx.orderItem.count({
        where: { orderId, status: "DRAFT", parentId: null },
      });
      if (drafts)
        throw ruleViolation(
          settings["kitchen.screenEnabled"]
            ? `Còn ${drafts} món chưa gửi bếp. Gửi bếp trước khi hoàn tất.`
            : `Còn ${drafts} món nháp. Chọn “Chốt món” trước khi hoàn tất.`,
        );
      if (input.clearBuyerDraft) await saveBuyerDraft(tx, actor.branchId, orderId, null);
      await completeInTx(tx, actor, order, input.buyer, shift.id);
      const cash = await tx.payment.count({ where: { orderId, kind: "CASH", voidedAt: null } });
      return {
        version: order.version,
        ticketIds,
        hasCash: cash > 0,
        paymentId: `complete-${orderId}`,
        appOrder: !!order.appOrderCode,
      };
    },
  );
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  const after = await afterPayment(
    actor,
    orderId,
    { completed: true, paymentId: result.paymentId },
    input,
    settings,
    result.hasCash,
  );
  notify(actor.branchId, orderId, result.version, true);
  if (result.appOrder) notifyAppChanged(actor.branchId);
  return { version: result.version, completed: true, ...after };
}

/**
 * Hủy một khoản đã thu khi đơn chưa xong (bấm nhầm hình thức, nhập sai số): cần quyền hoàn tiền,
 * thu ngân cần PIN quản lý. Khoản thu không bị xóa, chỉ ghi người hủy, lý do. Đơn đã hoàn tất thì
 * phải hoàn tiền (GĐ2).
 */
export async function voidPayment(
  actor: AuditActor,
  orderId: string,
  paymentId: string,
  version: number | null,
  reason: string,
  approvedBy: { id: string; name: string } | null,
) {
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    // Tiền trả lại khách lấy từ két của ca đang mở, nên khoản hủy tính vào ca này (KE-HOACH 5.4)
    const shift = await requireShift(tx, actor.branchId, "hủy khoản đã thu");
    const p = await tx.payment.findFirst({ where: { id: paymentId, orderId, voidedAt: null } });
    if (!p) throw notFound("Không tìm thấy khoản thu");
    await reverseTender(tx, actor, p, reason);
    await reverseEntry(tx, actor, "SALE", p.id);
    // Khi hủy khoản thu cuối, trả cọc về trạng thái chờ áp dụng để có thể sửa đơn.
    // Cọc vẫn nằm trên phiếu đặt bàn, không hoàn tiền hay ghi thêm phiếu quỹ.
    let paidTotal = order.paidTotal - p.amount;
    if (p.kind === "DEPOSIT" && paidTotal > 0)
      throw ruleViolation("Hủy các khoản thu thêm trước khi gỡ tiền cọc");
    const deposits =
      paidTotal > 0 && order.customerId
        ? await tx.payment.findMany({
            where: { orderId, kind: "DEPOSIT", voidedAt: null },
            select: { id: true, amount: true },
          })
        : [];
    const undoDeposit =
      deposits.length > 0 && deposits.reduce((s, d) => s + d.amount, 0) === paidTotal;
    const ids = undoDeposit ? [p.id, ...deposits.map((d) => d.id)] : [p.id];
    if (undoDeposit) paidTotal = 0;
    if (paidTotal === 0) {
      await tx.promotionUsage.deleteMany({ where: { orderId } });
      await saveBuyerDraft(tx, actor.branchId, orderId, null);
    }
    await tx.payment.updateMany({
      where: { orderId, id: { in: ids } },
      data: {
        voidShiftId: shift.id,
        voidedAt: new Date(),
        voidedBy: actor.userId,
        voidApprovedBy: approvedBy?.id ?? null,
        voidReason: reason,
      },
    });
    // Khoản thu đi kèm một khoản tiền về: tiền vẫn ở tài khoản quán nên trả về danh sách chờ xử lý
    const freed = await tx.bankCredit.updateMany({
      where: { paymentId: { in: ids } },
      data: {
        paymentId: null,
        status: "UNMATCHED",
        reason: "VOIDED",
        applied: null,
        note: null,
        handledBy: null,
        handledAt: null,
      },
    });
    await tx.order.update({
      where: { id: orderId },
      data: { paidTotal, paymentStatus: paidTotal > 0 ? "PARTIAL" : "UNPAID" },
    });
    await writeAudit(tx, actor, {
      action: "payment.void",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: {
        hinh_thuc: paymentLabel(p),
        so_tien: p.amount,
        ...(undoDeposit ? { go_coc: order.paidTotal - p.amount } : {}),
      },
      reason,
      approvedBy,
      sensitive: true,
    });
    return { version: order.version, paidTotal, freed: freed.count };
  });
  notify(actor.branchId, orderId, result.version, true);
  if (result.freed)
    publish({ type: "credit.changed", branchId: actor.branchId, data: { orderId } });
  return { version: result.version, paidTotal: result.paidTotal };
}

// ───────────────────────────── In tạm tính, in hóa đơn ─────────────────────────────

async function billData(branchId: string, orderId: string, cashier: string | null) {
  const view = await getOrder(branchId, orderId);
  const data = billDataFromView(view, { cashier });
  return { view, data };
}

/** Mã chuyển khoản của quán cho số tiền còn phải thu, nếu đã cài tài khoản nhận (1B.3.5, 5.6.6). */
export async function transferQr(branchId: string, amount: number, orderCode: string) {
  if (amount <= 0) return null;
  const target = await transferTarget(branchId);
  if (!target) return null;
  const { bank } = target;
  const content = transferMemo(target.prefix, orderCode);
  return {
    data: buildVietQr({ bin: bank.bankBin, accountNo: bank.accountNo, amount, content }),
    bank,
    content,
    amount,
    watched: target.watched,
  };
}

/**
 * In tạm tính (1B.3.2): tự gửi bếp món chưa gửi (theo cài đặt), đếm số lần in, bàn chuyển sang
 * "đã in tạm tính", in kèm mã VietQR đúng số tiền còn phải thu.
 */
export async function printProvisional(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  idempotencyKey?: string | null,
) {
  const out = await counterOutput(actor.branchId);
  const settings = await getSettings(actor.branchId);
  const result = await runIdempotent(
    idempotencyKey,
    actor,
    "order.provisional",
    { orderId, version },
    async (tx) => {
      const order = await lockOrder(tx, actor.branchId, orderId, version);
      await requireStopped(tx, orderId);
      await assertPayable(tx, orderId);
      const ticketIds = settings["order.autoSendOnProvisional"]
        ? (await sendDraftsInTx(tx, actor, order)).ticketIds
        : [];
      const count = order.provisionalCount + 1;
      const now = new Date();
      await tx.order.update({
        where: { id: orderId },
        data: {
          provisionalCount: count,
          provisionalAt: now,
          firstProvisionalAt: order.firstProvisionalAt ?? now,
        },
      });
      await writeAudit(tx, actor, {
        action: "order.provisional",
        entityType: "order",
        entityId: orderId,
        entityLabel: `Đơn ${order.code}`,
        after: { lan_in: count, tong: order.total },
      });
      return { version: order.version, count, ticketIds };
    },
  );
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  const { view, data } = await billData(actor.branchId, orderId, actor.userName);
  const due = view.depositInfo.due;
  // Khách đơn app trả tiền cho app nên tạm tính không in mã chuyển khoản
  const qr = view.appOrderCode || !due ? null : await transferQr(actor.branchId, due, view.code);
  const doc = billDoc(
    "PROVISIONAL",
    {
      ...data,
      printCount: result.count,
      invoiceLink: await invoiceLink(actor.branchId, orderId),
      paymentQr: qr
        ? {
            data: qr.data,
            caption: [
              `Quét mã để chuyển khoản ${formatMoney(due)}đ`,
              `${qr.bank.bankName} ${qr.bank.accountNo}`,
              qr.bank.accountName,
              // Pay2S tìm đơn theo nội dung, nên khách gõ tay cũng cần thấy nội dung đúng
              qr.watched && `Nội dung: ${qr.content}`,
            ]
              .filter(Boolean)
              .join("\n"),
          }
        : null,
    },
    await getTemplateOptions(actor.branchId, "PROVISIONAL"),
    await storeInfo(actor.branchId),
  );
  const printed = await printAtCounter(out, {
    branchId: actor.branchId,
    doc,
    dedupeKey: `print:provisional:${orderId}:${result.count}`,
  });
  notify(actor.branchId, orderId, result.version, true);
  return { version: result.version, count: result.count, ...printed };
}

/** Dữ liệu hóa đơn của đơn đã thu: khoản thu, tiền khách đưa, tiền thừa, người mua. */
async function receiptData(branchId: string, orderId: string, reprint: boolean) {
  const payments = await prisma.payment.findMany({
    where: { orderId, voidedAt: null },
    orderBy: { createdAt: "asc" },
  });
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      customer: true,
      einvoice: {
        include: {
          corrections: {
            where: { kind: "REPLACE", status: "ISSUED" },
            orderBy: { issuedAt: "desc" },
            take: 1,
          },
        },
      },
    },
  });
  const cashierId = payments.at(-1)?.createdBy ?? null;
  const cashier = cashierId
    ? ((await prisma.user.findUnique({ where: { id: cashierId } }))?.displayName ?? null)
    : null;
  const { data } = await billData(branchId, orderId, cashier);
  const cash = payments.filter((p) => p.kind === "CASH");
  const inv = order.einvoice;
  // Mã tra cứu hóa đơn điện tử (2.1.5): hóa đơn đã thay thế thì in mã của hóa đơn thay thế
  const settings = await getSettings(branchId);
  const issued = inv?.corrections[0] ?? (inv && inv.status !== "CANCELLED" ? inv : null);
  const portal = settings["einvoice.lookupPortal"] || null;
  const lookup = issued?.lookupCode
    ? { code: issued.lookupCode, url: issued.lookupUrl ?? portal }
    : null;
  const out: BillData = {
    ...data,
    at: (order.completedAt ?? new Date()).toISOString(),
    payments: payments
      .filter((p) => p.kind !== "DEPOSIT")
      .map((p) => ({ label: paymentLabel(p), amount: p.amount })),
    received: cash.length ? cash.reduce((s, p) => s + (p.received ?? p.amount), 0) : null,
    change: cash.reduce((s, p) => s + (p.change ?? 0), 0) || null,
    customer:
      order.customer || inv?.buyerCompany
        ? {
            name: inv?.buyerName || order.customer?.name || null,
            phone: order.customer?.phone ?? null,
            company: inv?.buyerCompany ?? null,
            taxCode: inv?.buyerTaxCode ?? null,
            address: inv?.buyerAddress ?? null,
          }
        : null,
    reprint,
    lookup,
    einvoicePending:
      !lookup &&
      settings["einvoice.provider"] !== "off" &&
      !!inv &&
      ["PENDING", "SENDING", "FAILED"].includes(inv.status),
  };
  return out;
}

/** In hóa đơn (1B.3.13): số liên theo cài đặt, mở két nếu có tiền mặt. */
/** Bản in hóa đơn của đơn đã thu (dùng khi in, in lại và kiểm thử). */
export async function receiptDoc(branchId: string, orderId: string, reprint: boolean) {
  return billDoc(
    "RECEIPT",
    await receiptData(branchId, orderId, reprint),
    await getTemplateOptions(branchId, "RECEIPT"),
    await storeInfo(branchId),
  );
}

export async function printReceipt(
  branchId: string,
  orderId: string,
  opts: { openDrawer?: boolean; reprint?: boolean; dedupeKey: string },
) {
  const out = await counterOutput(branchId);
  const s = await getSettings(branchId);
  return printAtCounter(out, {
    branchId,
    doc: await receiptDoc(branchId, orderId, !!opts.reprint),
    copies: opts.reprint ? 1 : s["receipt.copies"],
    openDrawer: opts.openDrawer,
    dedupeKey: opts.dedupeKey,
  });
}

/**
 * In lại hóa đơn đơn đã thu (1B.3.13): ghi chữ "IN LẠI", ghi nhật ký. `first`: màn thanh toán xin bản in
 * đầu tiên sau khi tiền về tự ghi thu (5.6.8). Quán in bằng hộp thoại của trình duyệt thì lúc tự ghi thu
 * chưa có trang nào nhận phiếu, nên bản này không ghi "IN LẠI".
 */
export async function reprintReceipt(actor: AuditActor, orderId: string, first = false) {
  const order = await prisma.order.findFirst({ where: { id: orderId, branchId: actor.branchId } });
  if (!order) throw notFound("Không tìm thấy đơn");
  if (order.status !== "COMPLETED") throw ruleViolation("Đơn chưa thu đủ tiền, chưa có hóa đơn");
  const fresh = first && (await neverPrinted(actor.branchId, orderId));
  const r = await printReceipt(actor.branchId, orderId, {
    reprint: !fresh,
    dedupeKey: `print:receipt:${orderId}:${newId()}`,
  });
  await writeAudit(prisma, actor, {
    action: fresh ? "order.print_receipt" : "order.reprint_receipt",
    entityType: "order",
    entityId: orderId,
    entityLabel: `Đơn ${order.code}`,
  });
  return r;
}

/** Đơn do máy tự ghi thu khi tiền về, quán in bằng trình duyệt và chưa ai mở phiếu lần nào. */
async function neverPrinted(branchId: string, orderId: string) {
  const [out, auto, printed] = await Promise.all([
    counterOutput(branchId),
    prisma.bankCredit.count({
      where: { branchId, orderId, status: "PAID", handledBy: null, handledAt: { not: null } },
    }),
    prisma.auditLog.count({
      where: {
        entityType: "order",
        entityId: orderId,
        action: { in: ["order.print_receipt", "order.reprint_receipt"] },
      },
    }),
  ]);
  return out.via === "browser" && auto > 0 && printed === 0;
}
