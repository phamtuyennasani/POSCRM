import "server-only";
import { z } from "zod";
import { transaction, type Tx } from "@/lib/db";
import { badRequest, notFound, ruleViolation } from "@/lib/errors";
import { formatMoney } from "@/lib/format";
import { mulRatio } from "@/lib/money";
import { lineAmount, toMilli } from "@/lib/quantity";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import type { SettingsMap } from "@/modules/settings/registry";
import { lockOrder, notify, recalcOrder } from "./orders";
import { adjustmentText, orderSurchargeSchema, toggleOrderSurcharge } from "./surcharges";

// Giảm giá từng món, sửa giá (1B.2.2) và giảm giá cả đơn (1B.2.3), KE-HOACH 5.3 và 5.6.
// Quyền và PIN quản lý kiểm tra ở API; ở đây chỉ kiểm tra quy tắc và ghi người làm, người duyệt.

type Approver = { id: string; name: string } | null;

const adjustment = {
  type: z.enum(["PERCENT", "AMOUNT"]),
  value: z.number().int().min(0), // PERCENT: phần vạn (1000 = 10%); AMOUNT: đồng; 0 là bỏ giảm giá
  reason: z.string().trim().max(255).default(""),
};

function checkAdjustment(
  v: { type: "PERCENT" | "AMOUNT"; value: number; reason: string },
  ctx: z.RefinementCtx,
) {
  if (v.type === "PERCENT" && v.value > 10000)
    ctx.addIssue({ code: "custom", path: ["value"], message: "Giảm tối đa 100%" });
  if (v.value > 0 && !v.reason)
    ctx.addIssue({ code: "custom", path: ["reason"], message: "Chưa chọn lý do giảm giá" });
}

export const discountSchema = z.object(adjustment).superRefine(checkAdjustment);
export type DiscountInput = z.infer<typeof discountSchema>;

export const priceEditSchema = z.object({
  unitPrice: z.number().int().min(0).max(1_000_000_000),
  reason: z.string().trim().max(255).default(""),
});

/**
 * Thu ngân (quyền giảm giá ở mức "cần PIN quản lý") có cần PIN không: giảm theo % so với hạn mức %,
 * theo số tiền so với hạn mức tiền (KE-HOACH 5.6). Bỏ giảm giá không cần duyệt.
 */
export function discountNeedsApproval(
  kind: "item" | "order",
  input: { type: "PERCENT" | "AMOUNT"; value: number },
  settings: SettingsMap,
): boolean {
  if (input.value <= 0) return false;
  const pct = settings[kind === "item" ? "discount.itemPercent" : "discount.orderPercent"];
  const amount = settings[kind === "item" ? "discount.itemAmount" : "discount.orderAmount"];
  return input.type === "PERCENT" ? input.value > pct * 100 : input.value > amount;
}

const label = (type: "PERCENT" | "AMOUNT", value: number) =>
  value > 0 ? adjustmentText(type, value) : "Không giảm";

/** Dòng món được giảm giá, sửa giá: dòng chính (không phải món con combo), chưa hủy. */
async function editableLine(tx: Tx, orderId: string, itemId: string) {
  const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId } });
  if (!item) throw notFound("Không tìm thấy món");
  if (item.parentId) throw ruleViolation("Món trong combo thì giảm giá hoặc sửa giá cả combo");
  if (item.status === "CANCELLED") throw ruleViolation("Món đã hủy");
  if (item.status === "PENDING_CONFIRM") throw ruleViolation("Món khách gọi chưa xác nhận");
  return item;
}

export async function setItemDiscount(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
  raw: z.input<typeof discountSchema>,
  approvedBy: Approver,
) {
  const input = discountSchema.parse(raw);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const item = await editableLine(tx, orderId, itemId);
    const gross = lineAmount(
      item.unitPrice + item.modifierTotal,
      Math.max(0, toMilli(item.quantity) - toMilli(item.returnedQty)),
    );
    if (input.type === "AMOUNT" && input.value > gross)
      throw badRequest(`Giảm nhiều hơn thành tiền của món (${formatMoney(gross)}đ)`);
    const before = label(
      item.discountRate != null ? "PERCENT" : "AMOUNT",
      item.discountRate ?? item.discount,
    );
    const none = input.value === 0;
    await tx.orderItem.update({
      where: { id: item.id },
      data: none
        ? {
            discount: 0,
            discountRate: null,
            discountReason: null,
            discountBy: null,
            discountApprovedBy: null,
          }
        : {
            discountRate: input.type === "PERCENT" ? input.value : null,
            discount: input.type === "PERCENT" ? mulRatio(gross, input.value, 10000) : input.value,
            discountReason: input.reason,
            discountBy: actor.userId,
            discountApprovedBy: approvedBy?.id ?? null,
          },
    });
    await recalcOrder(tx, orderId);
    await writeAudit(tx, actor, {
      action: "order.item_discount",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code} · ${item.name}`,
      before: { giam_gia: before },
      after: { giam_gia: label(input.type, input.value) },
      reason: none ? null : input.reason,
      approvedBy,
      sensitive: !none,
    });
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version, true);
  return result;
}

/** Sửa giá món tại thu ngân: giữ giá gốc để đối chiếu; sửa về đúng giá gốc là bỏ sửa giá. */
export async function setItemPrice(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
  raw: z.input<typeof priceEditSchema>,
  approvedBy: Approver,
) {
  const input = priceEditSchema.parse(raw);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const item = await editableLine(tx, orderId, itemId);
    if (await tx.timeSession.count({ where: { itemId } }))
      throw badRequest("Hãy chỉnh giờ của phiên thay cho sửa giá");
    if (input.unitPrice === item.unitPrice) return { version: order.version };
    const original = item.originalPrice ?? item.unitPrice;
    const back = input.unitPrice === original;
    if (!back && !input.reason) throw badRequest("Chưa nhập lý do sửa giá");
    await tx.orderItem.update({
      where: { id: item.id },
      data: {
        unitPrice: input.unitPrice,
        originalPrice: back ? null : original,
        priceReason: back ? null : input.reason,
      },
    });
    // Giảm theo số tiền không được vượt thành tiền mới
    if (item.discountRate == null && item.discount > 0) {
      const gross = lineAmount(
        input.unitPrice + item.modifierTotal,
        Math.max(0, toMilli(item.quantity) - toMilli(item.returnedQty)),
      );
      if (item.discount > gross)
        await tx.orderItem.update({ where: { id: item.id }, data: { discount: gross } });
    }
    await recalcOrder(tx, orderId);
    await writeAudit(tx, actor, {
      action: "order.price_edit",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code} · ${item.name}`,
      before: { gia: item.unitPrice },
      after: { gia: input.unitPrice, gia_goc: original },
      reason: back ? "Trả về giá gốc" : input.reason,
      approvedBy,
      sensitive: true,
    });
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version, true);
  return result;
}

/** Giảm giá cả đơn (KE-HOACH 5.3 bước 2): mỗi đơn một mức, giá trị 0 là bỏ giảm giá. */
export async function setOrderDiscount(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: z.input<typeof discountSchema>,
  approvedBy: Approver,
) {
  const input = discountSchema.parse(raw);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const current = await tx.orderDiscount.findUnique({ where: { orderId } });
    const before = current ? label(current.type, current.value) : "Không giảm";
    if (input.value === 0) {
      if (!current) return { version: order.version };
      await tx.orderDiscount.delete({ where: { id: current.id } });
    } else {
      if (input.type === "AMOUNT" && input.value > order.itemsTotal)
        throw badRequest(`Giảm nhiều hơn tiền hàng (${formatMoney(order.itemsTotal)}đ)`);
      const data = {
        type: input.type,
        value: input.value,
        reason: input.reason,
        createdBy: actor.userId,
        approvedBy: approvedBy?.id ?? null,
      };
      await tx.orderDiscount.upsert({
        where: { orderId },
        create: { orderId, ...data },
        update: data,
      });
    }
    await recalcOrder(tx, orderId);
    await writeAudit(tx, actor, {
      action: "order.discount",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { giam_gia_don: before },
      after: { giam_gia_don: label(input.type, input.value) },
      reason: input.value ? input.reason : null,
      approvedBy,
      sensitive: input.value > 0,
    });
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version, true);
  return result;
}

export async function setOrderSurcharge(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: z.input<typeof orderSurchargeSchema>,
) {
  const input = orderSurchargeSchema.parse(raw);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    if (await toggleOrderSurcharge(tx, actor, order, input)) await recalcOrder(tx, orderId);
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version, true);
  return result;
}
