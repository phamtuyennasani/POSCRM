import { closePaymentRequest } from "@/modules/payments/request-state";
import { workplace } from "@/modules/auth/branch-access";
import { P } from "@/modules/auth/permissions";
import { startService, stopCancelled, isService } from "@/modules/extensions/session";
import { serviceConfig } from "@/modules/extensions/time";
import { eventMessage } from "@/modules/messages/service";
import { checkOrderStock, wasteForOrder } from "@/modules/inventory/sales";
import "server-only";
import { policy } from "@/modules/crm/profiles";
import { crmPrice } from "@/modules/crm/promotions";
import { choiceSchema, type Benefits } from "@/modules/crm/discounts";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { AppError, badRequest, conflict, notFound, ruleViolation } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { formatMoney, formatQty } from "@/lib/format";
import { newId } from "@/lib/id";
import { lineAmount, milliToDecimalString, toMilli, type Milli } from "@/lib/quantity";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { nextSequence, formatDocCode } from "@/modules/sequences/sequences";
import { getSettings } from "@/modules/settings/settings";
import { publish } from "@/modules/realtime/bus";
import { runIdempotent } from "@/modules/system/idempotency";
import { resolveTaxRate, type PricingSettings } from "./pricing";
import { priceInput, type PricingSnapshot } from "./price-input";
import { syncAutoSurcharges } from "./surcharges";
import { createKitchenTickets, queueKitchenPrint } from "./kitchen";
import { flowStatus, readyOf } from "@/modules/kitchen/progress";
import { manualServiceIds } from "@/modules/kitchen/screen";
import { directItems, readyForPickup } from "@/modules/kitchen/direct";
import { priceLookup } from "@/modules/price-lists/order-pricing";
import { appOrderFields } from "@/modules/app-orders/fields";
import { appCodeSchema } from "@/modules/app-orders/shared";
import { appOrderName } from "./label";
import { MAX_ORDER_TABLES, orderedSeats } from "./seating";

// Lõi đơn hàng (1A.4): mở đơn, gọi món, gửi bếp, hủy món, nhập cân, ra món, kiểm đồ.
// Mọi lệnh sửa đơn mang số phiên bản (1A.4.11); lệnh tạo đơn và thêm món có mã chống trùng (1A.4.12).

/** Người có quyền hủy món đã đồng ý chưa; `by` là người nhập PIN duyệt, để trống khi người làm tự có quyền. */
export interface Approved {
  allowed: boolean;
  by: { id: string; name: string } | null;
}
const NOT_APPROVED: Approved = { allowed: false, by: null };

const id = z.string().length(26);
const qtySchema = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    const m = toMilli(v);
    if (m <= 0) throw new Error();
    return m;
  } catch {
    ctx.addIssue({ code: "custom", message: "Số lượng không hợp lệ" });
    return z.NEVER;
  }
});

export const openOrderSchema = z.object({
  type: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]).default("DINE_IN"),
  // Đơn từ app giao đồ ăn (2.7.1): app nào, mã đơn trên app
  channelId: id.nullable().optional(),
  appOrderCode: appCodeSchema.nullable().optional(),
  tableIds: z.array(id).max(MAX_ORDER_TABLES).default([]),
  guestCount: z.number().int().min(1).max(500).default(1),
  note: z.string().max(500).optional().nullable(),
  // Bàn đang có đơn: tạo thêm một hóa đơn ở cùng bàn (tách hóa đơn, 1B.1.6)
  allowShared: z.boolean().default(false),
  // Nhân viên phụ trách; để trống là người mở đơn
  staffId: id.nullable().optional(),
  // Món tự thêm khi mở đơn: bỏ chọn món nào thì không thêm món đó (theo id dòng cài đặt)
  skipDefaultItemIds: z.array(id).max(20).default([]),
});

export const newItemSchema = z.object({
  productId: id,
  variantId: id.nullable().optional(),
  quantity: qtySchema.default(1000),
  modifiers: z
    .array(z.object({ modifierId: id, quantity: z.number().int().min(1).max(50).default(1) }))
    .max(30)
    .default([]),
  note: z.string().trim().max(255).optional().nullable(),
  priority: z.boolean().default(false),
  takeaway: z.boolean().default(false),
  // Combo tự chọn: món chọn ở từng nhóm
  comboSelections: z
    .array(
      z.object({
        groupId: id,
        items: z.array(z.object({ productId: id, variantId: id.nullable().optional() })).max(50),
      }),
    )
    .max(20)
    .default([]),
});
export type NewItem = z.input<typeof newItemSchema>;

export const updateItemSchema = z.object({
  quantity: qtySchema.optional(),
  note: z.string().trim().max(255).nullable().optional(),
  priority: z.boolean().optional(),
  takeaway: z.boolean().optional(),
});

const OPEN_STATUSES = ["PENDING_CONFIRM", "DRAFT", "SENT", "PREPARING", "READY", "SERVED"] as const;

export function versionConflict() {
  return new AppError(
    "VERSION_CONFLICT",
    "Đơn vừa được sửa ở máy khác. Đã tải lại đơn, kiểm tra rồi làm lại.",
  );
}

/** Đơn app không làm tròn: tổng đơn phải khớp số tiền trên app (2.7.1, quyết định 79). */
export async function pricingSettings(
  branchId: string,
  order?: { appOrderCode: string | null },
): Promise<PricingSettings & { tax: { rateBp: number; rateAfterBp: number; switchDay: string } }> {
  const s = await getSettings(branchId);
  return {
    taxMethod: s["tax.method"],
    pricesIncludeTax: s["tax.pricesIncludeTax"],
    roundingStep: order?.appOrderCode ? 0 : s["rounding.step"],
    roundingMode: s["rounding.mode"],
    tax: {
      rateBp: s["tax.defaultRate"],
      rateAfterBp: s["tax.rateAfter"],
      switchDay: s["tax.switchDay"],
    },
  };
}

/**
 * Khóa đơn để sửa: đúng phiên bản thì tăng phiên bản, sai thì báo xung đột. Khóa trước rồi mới đọc để
 * máy chờ khóa thấy đúng món, tiền, trạng thái máy trước vừa ghi (ví dụ đơn vừa thu đủ).
 */
export async function lockOrder(
  tx: Tx,
  branchId: string,
  orderId: string,
  version: number | null | undefined,
) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findFirst({ where: { id: orderId, branchId } });
  if (!order) throw notFound("Không tìm thấy đơn");
  if (order.status !== "OPEN") throw ruleViolation("Đơn đã đóng, không sửa được nữa");
  if (order.paymentStatus === "PAID") throw ruleViolation("Đơn đã trả đủ, không sửa được nữa");
  const where = version == null ? { id: orderId } : { id: orderId, version };
  const r = await tx.order.updateMany({ where, data: { version: { increment: 1 } } });
  if (r.count === 0) throw versionConflict();
  return { ...order, version: order.version + 1 };
}

/** Tính lại tiền cả đơn bằng hàm tính tiền duy nhất và ghi vào các cột (KE-HOACH 5.3). */
export async function recalcOrder(tx: Tx, orderId: string, verifyCode = false) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { discount: true, surcharges: { orderBy: { createdAt: "asc" } } },
  });
  const items = await tx.orderItem.findMany({
    where: { orderId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const settings = await pricingSettings(order.branchId, order);
  const {
    price: result,
    benefits,
    base,
  } = await crmPrice(
    tx,
    order,
    items,
    priceInput(items, order.discount, order.surcharges, settings),
    verifyCode,
  );
  if (
    order.paidTotal &&
    JSON.stringify(
      (order.benefits as unknown as Benefits | null)?.applied.map((b) => [b.id, b.amount]) ?? [],
    ) !== JSON.stringify(benefits?.applied.map((b) => [b.id, b.amount]) ?? [])
  )
    throw ruleViolation("Khuyến mại thay đổi. Hủy khoản đã thu trước khi sửa đơn.");
  if (order.paidTotal && order.customerId && result.total < order.total) {
    const redeemed = await tx.payment.aggregate({
      where: { orderId, kind: "POINTS", voidedAt: null },
      _sum: { amount: true },
    });
    if (
      redeemed._sum.amount &&
      redeemed._sum.amount * 100 > result.total * (await policy(tx, order.branchId)).maxPercent
    )
      throw ruleViolation("Tổng mới vượt hạn mức đổi điểm. Hủy khoản thu bằng điểm trước khi sửa.");
  }
  // Ghi cùng giao dịch với tổng tiền. Thu tiền luôn dùng đúng lần tính cuối của đơn.
  const snapshot: PricingSnapshot = {
    tax: { method: settings.taxMethod, pricesIncludeTax: settings.pricesIncludeTax },
    price: result,
  };
  // Đã thu một phần thì không cho tổng xuống dưới số đã thu (KE-HOACH 5.4); hoàn tiền làm ở GĐ2
  if (result.total < order.paidTotal)
    throw ruleViolation(
      `Khách đã trả ${formatMoney(order.paidTotal)}đ, tổng mới ${formatMoney(result.total)}đ thấp hơn. Hủy bớt khoản đã thu trước.`,
    );
  for (const l of result.lines) {
    const item = items.find((i) => i.id === l.id)!;
    // Giảm theo % thì ghi lại số tiền giảm theo số lượng mới
    const discount =
      item.discountRate != null
        ? base.lines.find((line) => line.id === l.id)!.discount
        : item.discount;
    if (item.amount !== l.amount || item.discount !== discount)
      await tx.orderItem.update({ where: { id: l.id }, data: { amount: l.amount, discount } });
  }
  if (order.discount && order.discount.amount !== base.orderDiscount)
    await tx.orderDiscount.update({
      where: { id: order.discount.id },
      data: { amount: base.orderDiscount },
    });
  for (const s of order.surcharges) {
    const amount = s.active ? (result.surcharges.find((x) => x.id === s.id)?.amount ?? 0) : 0;
    if (s.amount !== amount)
      await tx.orderSurcharge.update({ where: { id: s.id }, data: { amount } });
  }
  await tx.order.update({
    where: { id: orderId },
    data: {
      benefits: benefits ? (benefits as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      itemsTotal: result.itemsTotal,
      orderDiscount: result.orderDiscount,
      surchargeTotal: result.surchargeTotal,
      taxTotal: result.taxTotal,
      taxAdded: result.taxAdded,
      rounding: result.rounding,
      total: result.total,
      pricingSnapshot: snapshot as unknown as Prisma.InputJsonValue,
    },
  });
  return result;
}

export function notify(branchId: string, orderId: string, version: number, tables = false) {
  publish({ type: "order.updated", branchId, data: { orderId, version } });
  if (tables) publish({ type: "tables.changed", branchId, data: { orderId } });
}

// ───────────────────────────── Mở đơn ─────────────────────────────

export async function openOrder(
  actor: AuditActor,
  raw: z.input<typeof openOrderSchema>,
  idempotencyKey?: string | null,
) {
  const input = openOrderSchema.parse(raw);
  const branchId = actor.branchId;
  if (input.type === "DINE_IN" && input.tableIds.length === 0) throw badRequest("Chưa chọn bàn");
  const { channelId, appOrderCode } = input;
  if (input.type === "DELIVERY") {
    if (!channelId) throw badRequest("Chọn app của đơn");
    if (!appOrderCode) throw badRequest("Nhập mã đơn trên app");
    if (input.tableIds.length) throw badRequest("Đơn từ app không xếp bàn");
  } else if (channelId || appOrderCode) throw badRequest("Chỉ đơn từ app mới ghi mã đơn của app");
  const settings = await getSettings(branchId);
  const day = businessDay(new Date(), settings["day.cutoff"], settings["day.timezone"]);
  const result = await runIdempotent(idempotencyKey, actor, "order.open", input, (tx) =>
    openInTx(tx, actor, input, day),
  );
  notify(branchId, result.id, result.version, true);
  return result;
}

export async function openInTx(
  tx: Tx,
  actor: AuditActor,
  input: z.output<typeof openOrderSchema>,
  day: string,
  booking?: { customerId: string; items: { productId: string; quantity: number }[] },
) {
  const { branchId } = actor,
    { channelId, appOrderCode } = input;

  const tables = await tx.diningTable.findMany({
    where: { id: { in: input.tableIds }, branchId, deletedAt: null, active: true },
  });
  if (tables.length !== input.tableIds.length) throw badRequest("Có bàn không còn dùng");
  // Khóa các bàn để hai máy mở cùng một bàn cùng lúc thì máy sau thấy bàn đã có khách
  if (input.tableIds.length) {
    await tx.$queryRaw`SELECT id FROM tables WHERE id IN (${Prisma.join(input.tableIds)}) FOR UPDATE`;
  }
  if (!input.allowShared && tables.length) {
    const busy = await tx.orderTable.findFirst({
      where: { tableId: { in: input.tableIds }, releasedAt: null, order: { status: "OPEN" } },
      include: { table: true, order: true },
    });
    if (busy)
      throw conflict(`${busy.table.name} đang có khách (đơn ${busy.order.code})`, {
        orderId: busy.orderId,
      });
  }
  if (input.staffId) {
    const staff = await tx.userBranchRole.findFirst({
      where: {
        ...workplace(branchId),
        userId: input.staffId,
        role: { branchId, deletedAt: null },
        user: { active: true, deletedAt: null },
      },
      select: { userId: true },
    });
    if (
      !staff ||
      (await tx.employee.count({
        where: { branchId, userId: input.staffId, leftOn: { not: null } },
      }))
    )
      throw badRequest("Nhân viên phụ trách không thuộc chi nhánh");
  }
  const app =
    channelId && appOrderCode
      ? await appOrderFields(tx, branchId, day, { channelId, appOrderCode })
      : null;
  const n = await nextSequence(branchId, "DH", "", tx);
  const queueNumber =
    input.type === "TAKEAWAY" ? await nextSequence(branchId, "STT", day, tx) : null;
  const order = await tx.order.create({
    data: {
      branchId,
      code: formatDocCode("DH", n),
      type: input.type,
      businessDay: day,
      customerId: booking?.customerId,
      guestCount: input.guestCount,
      note: input.note || null,
      queueNumber,
      staffId: input.staffId ?? actor.userId,
      createdBy: actor.userId,
      ...app,
      tables: { create: orderedSeats(input.tableIds) },
    },
  });
  // Thu khác tự áp dụng theo loại đơn, khu vực bàn (1B.2.4)
  const surcharged = await syncAutoSurcharges(tx, order.id);
  // Món tự thêm khi mở đơn (1A.4.8)
  const defaults = await tx.defaultOrderItem.findMany({ where: { branchId, active: true } });
  const auto = defaults.filter(
    (d) =>
      !app &&
      (d.orderTypes as string[]).includes(input.type) &&
      !input.skipDefaultItemIds.includes(d.id),
  );
  if (auto.length) {
    await insertItems(
      tx,
      actor,
      order.id,
      day,
      auto.map((d) => ({
        productId: d.productId,
        variantId: d.variantId,
        quantity: d.perGuest ? toMilli(d.quantity) * input.guestCount : toMilli(d.quantity),
      })),
      { skipSoldOut: true },
    );
  }
  if (booking?.items.length)
    await insertItems(
      tx,
      actor,
      order.id,
      day,
      booking.items.map((i) => ({ productId: i.productId, quantity: i.quantity * 1000 })),
    );
  if (auto.length || surcharged || booking) await recalcOrder(tx, order.id);
  if (auto.length || booking?.items.length) await checkOrderStock(tx, branchId, order.id);
  await writeAudit(tx, actor, {
    action: "order.open",
    entityType: "order",
    entityId: order.id,
    entityLabel: `Đơn ${order.code}`,
    after: {
      ban:
        input.tableIds.map((id) => tables.find((t) => t.id === id)?.name).join(", ") ||
        (app && appOrderName(app)) ||
        "Mang về",
      so_khach: input.guestCount,
    },
  });
  return { id: order.id, code: order.code, version: order.version };
}

// ───────────────────────────── Gọi món ─────────────────────────────

interface ItemDraft {
  productId: string;
  variantId?: string | null;
  quantity: Milli;
  modifiers?: { modifierId: string; quantity: number }[];
  note?: string | null;
  priority?: boolean;
  takeaway?: boolean;
  comboSelections?: {
    groupId: string;
    items: { productId: string; variantId?: string | null }[];
  }[];
}

/** Đưa món vào đơn ở trạng thái nháp, chụp lại tên, giá, thuế suất, khu chế biến (1A.4.3 đến 1A.4.6). */
export async function insertItems(
  tx: Tx,
  actor: AuditActor,
  orderId: string,
  day: string,
  drafts: ItemDraft[],
  opts: { skipSoldOut?: boolean; qr?: boolean; buffet?: boolean; weighed?: boolean } = {},
): Promise<string[]> {
  const branchId = actor.branchId;
  const now = new Date();
  const s = await pricingSettings(branchId);
  const ids = [
    ...new Set(
      drafts.flatMap((d) => [
        d.productId,
        ...(d.comboSelections ?? []).flatMap((g) => g.items.map((i) => i.productId)),
      ]),
    ),
  ];
  const products = await tx.product.findMany({
    where: { id: { in: ids }, branchId, deletedAt: null },
    include: {
      category: true,
      variants: { where: { deletedAt: null } },
      modifierLinks: true,
      comboItems: { include: { product: { include: { variants: true } } } },
      comboGroups: { include: { items: true } },
    },
  });
  // Món thành phần combo cố định cũng cần thông tin khu chế biến, thuế
  const componentIds = products.flatMap((p) => p.comboItems.map((c) => c.productId));
  const components = await tx.product.findMany({
    where: { id: { in: componentIds } },
    include: { category: true, variants: true },
  });
  const all = new Map([...components, ...products].map((p) => [p.id, p]));
  const categories = await tx.category.findMany({
    where: { branchId },
    include: { modifierLinks: true },
  });
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const stationOf = (p: { stationId: string | null; categoryId: string }) => {
    if (p.stationId) return p.stationId;
    let cur: string | null = p.categoryId;
    while (cur) {
      const c = catMap.get(cur);
      if (!c) break;
      if (c.stationId) return c.stationId;
      cur = c.parentId;
    }
    return null;
  };
  const modGroupIdsOf = (p: {
    id: string;
    categoryId: string;
    modifierLinks: { groupId: string }[];
  }) => {
    const out = new Set(p.modifierLinks.map((l) => l.groupId));
    let cur: string | null = p.categoryId;
    while (cur) {
      const c = catMap.get(cur);
      if (!c) break;
      c.modifierLinks.forEach((l) => out.add(l.groupId));
      cur = c.parentId;
    }
    return out;
  };
  const taxOf = (p: { taxRate: string; alcoholTobacco: boolean }) => resolveTaxRate(p, s.tax, day);
  const nameWithVariant = (name: string, v?: { name: string } | null) =>
    v ? `${name} (${v.name})` : name;

  // Bảng giá áp cho đơn lúc này (2.6.4): khung giờ, khu vực bàn, kênh, hoặc bảng thu ngân đã chọn
  const priceOf = await priceLookup(tx, orderId, products, now);

  const settings = await getSettings(branchId);
  const last = await tx.orderItem.aggregate({
    where: { orderId },
    _max: { sortOrder: true },
    _min: { sortOrder: true },
  });
  let order = settings["order.newItemsFirst"]
    ? (last._min.sortOrder ?? 0)
    : (last._max.sortOrder ?? 0);
  const nextOrder = () => (settings["order.newItemsFirst"] ? --order : ++order);
  const created: string[] = [];

  for (const d of drafts) {
    const p = products.find((x) => x.id === d.productId);
    if (!p || !p.active) throw badRequest("Món đã ngừng bán");
    if (p.soldOutUntil && p.soldOutUntil > now) {
      if (opts.skipSoldOut) continue;
      throw ruleViolation(`${p.name} đang hết`);
    }
    const service = p.serviceConfig ? serviceConfig.parse(p.serviceConfig) : null;
    if (!service && p.kind !== "NORMAL" && p.kind !== "COMBO")
      throw badRequest("Loại món này chưa bán được");
    if (service && (opts.qr || opts.buffet || opts.weighed))
      throw badRequest("Chỉ mở dịch vụ tại thu ngân");
    if (opts.weighed && !p.byWeight) throw badRequest("Món không bán theo cân");
    const variant = d.variantId ? p.variants.find((v) => v.id === d.variantId && v.active) : null;
    if (d.variantId && !variant) throw badRequest(`Cỡ món của ${p.name} không còn`);
    const activeVariants = p.variants.filter((v) => v.active);
    if (!d.variantId && activeVariants.length > 0) throw badRequest(`Chưa chọn cỡ cho ${p.name}`);

    // Topping, lựa chọn: chỉ nhận lựa chọn thuộc nhóm gắn với món, đúng số lượng chọn
    const allowedGroups = service ? new Set<string>() : modGroupIdsOf(p);
    const mods = d.modifiers ?? [];
    const modRows = mods.length
      ? await tx.modifier.findMany({
          where: { id: { in: mods.map((m) => m.modifierId) }, deletedAt: null, active: true },
          include: { group: true },
        })
      : [];
    if (
      modRows.length !== new Set(mods.map((m) => m.modifierId)).size ||
      modRows.some((m) => !allowedGroups.has(m.groupId))
    ) {
      throw badRequest(`Lựa chọn không áp dụng cho ${p.name}`);
    }
    if (allowedGroups.size) {
      const groups = await tx.modifierGroup.findMany({
        where: { id: { in: [...allowedGroups] }, deletedAt: null, active: true },
      });
      for (const g of groups) {
        const count = mods
          .filter((m) => modRows.find((r) => r.id === m.modifierId)?.groupId === g.id)
          .reduce((s2, m) => s2 + (g.allowQuantity ? m.quantity : 1), 0);
        if (count < g.minSelect)
          throw badRequest(`${p.name}: chọn ít nhất ${g.minSelect} mục ở "${g.name}"`);
        if (g.maxSelect > 0 && count > g.maxSelect)
          throw badRequest(`${p.name}: chọn tối đa ${g.maxSelect} mục ở "${g.name}"`);
      }
    }
    const modTotal = mods.reduce((sum, m) => {
      const r = modRows.find((x) => x.id === m.modifierId)!;
      return sum + r.price * (r.group.allowQuantity ? m.quantity : 1);
    }, 0);

    const price = priceOf(p, variant);
    const note = d.note?.trim() || null;
    const priority = d.priority ?? false;
    const takeaway = d.takeaway ?? false;

    // Cùng món, cùng lựa chọn, cùng ghi chú, đang nháp thì cộng số lượng (1A.4.4). Khác giá (vừa hết
    // giờ vàng, dòng cũ đã sửa giá tay) thì thành dòng riêng để không gọi thêm theo giá cũ (2.6.4)
    if (!opts.qr && !opts.buffet && p.kind === "NORMAL" && !p.byWeight) {
      const sameKey = JSON.stringify(mods.map((m) => [m.modifierId, m.quantity]).sort());
      const candidates = await tx.orderItem.findMany({
        where: {
          orderId,
          productId: p.id,
          variantId: variant?.id ?? null,
          status: "DRAFT",
          parentId: null,
          note,
          priority,
          takeaway,
          discount: 0,
          unitPrice: price.unitPrice,
          originalPrice: null,
        },
        include: { modifiers: true },
      });
      const same = candidates.find(
        (c) =>
          JSON.stringify(c.modifiers.map((m) => [m.modifierId, m.quantity]).sort()) === sameKey,
      );
      if (same) {
        await tx.orderItem.update({
          where: { id: same.id },
          data: { quantity: milliToDecimalString(toMilli(same.quantity) + d.quantity) },
        });
        created.push(same.id);
        continue;
      }
    }

    const parent = await tx.orderItem.create({
      data: {
        source: opts.qr ? "QR" : undefined,
        orderId,
        productId: p.id,
        variantId: variant?.id ?? null,
        name: nameWithVariant(p.name, variant),
        unit: p.unit,
        ...price,
        quantity: milliToDecimalString(d.quantity),
        byWeight: p.byWeight,
        pendingWeight: p.byWeight && !opts.weighed,
        modifierTotal: modTotal,
        taxRateCode: p.alcoholTobacco ? "R10" : p.taxRate,
        taxRateBp: taxOf(p),
        stationId: service || p.kind === "COMBO" ? null : stationOf(p),
        ...(service && p.kind !== "COMBO"
          ? { status: "SERVED" as const, servedQty: milliToDecimalString(d.quantity), sentAt: now }
          : {}),
        note,
        priority,
        takeaway,
        createdBy: actor.userId,
        sortOrder: nextOrder(),
        modifiers: {
          create: mods.map((m) => {
            const r = modRows.find((x) => x.id === m.modifierId)!;
            return {
              modifierId: r.id,
              groupName: r.group.name,
              name: r.name,
              price: r.price,
              quantity: r.group.allowQuantity ? m.quantity : 1,
            };
          }),
        },
      },
    });
    created.push(parent.id);
    if (service)
      await startService(
        tx,
        branchId,
        parent.id,
        service,
        d.quantity / 1000,
        price.unitPrice,
        settings["day.timezone"],
        now,
      );

    // Combo: dòng con giá 0, đi về đúng khu chế biến của món con (1A.4.6, T1A.7)
    if (p.kind === "COMBO") {
      const children: {
        product: (typeof components)[number] | (typeof products)[number];
        variantId: string | null;
        quantity: Milli;
      }[] = [];
      for (const ci of p.comboItems) {
        const cp = all.get(ci.productId);
        if (!cp) continue;
        children.push({ product: cp, variantId: ci.variantId, quantity: toMilli(ci.quantity) });
      }
      const selections = d.comboSelections ?? [];
      for (const g of p.comboGroups) {
        const picked = selections.find((x) => x.groupId === g.id)?.items ?? [];
        if (picked.length < g.minSelect || picked.length > g.maxSelect) {
          throw badRequest(
            g.minSelect === g.maxSelect
              ? `${p.name}: nhóm "${g.name}" phải chọn đúng ${g.minSelect} món`
              : `${p.name}: nhóm "${g.name}" chọn từ ${g.minSelect} đến ${g.maxSelect} món`,
          );
        }
        for (const it of picked) {
          const allowed = g.items.find(
            (x) => x.productId === it.productId && (x.variantId ?? null) === (it.variantId ?? null),
          );
          if (!allowed) throw badRequest(`${p.name}: món chọn không có trong nhóm "${g.name}"`);
          const cp = all.get(it.productId);
          if (!cp) throw badRequest("Món trong combo không còn");
          children.push({ product: cp, variantId: it.variantId ?? null, quantity: 1000 });
          if (allowed.extraPrice) {
            await tx.orderItemModifier.create({
              data: {
                itemId: parent.id,
                groupName: g.name,
                name: `Đổi ${cp.name}`,
                price: allowed.extraPrice,
                quantity: 1,
              },
            });
            await tx.orderItem.update({
              where: { id: parent.id },
              data: { modifierTotal: { increment: allowed.extraPrice } },
            });
          }
        }
      }
      for (const c of children) {
        const v = c.variantId ? c.product.variants.find((x) => x.id === c.variantId) : null;
        await tx.orderItem.create({
          data: {
            // Mã tăng dần trong cùng mili giây: món con giữ đúng thứ tự khai báo trong combo
            id: newId(),
            orderId,
            source: opts.qr ? "QR" : undefined,
            productId: c.product.id,
            variantId: c.variantId,
            parentId: parent.id,
            name: nameWithVariant(c.product.name, v),
            unit: c.product.unit,
            unitPrice: 0,
            quantity: milliToDecimalString(Math.round((c.quantity * d.quantity) / 1000)),
            taxRateCode: parent.taxRateCode,
            taxRateBp: parent.taxRateBp,
            // Tắt "tách món combo" thì cả combo về khu của combo (khu riêng của món con nếu combo chưa gán khu)
            stationId: settings["kitchen.splitCombo"]
              ? stationOf(c.product)
              : (stationOf(p) ?? stationOf(c.product)),
            note,
            priority,
            takeaway,
            createdBy: actor.userId,
            sortOrder: parent.sortOrder,
          },
        });
      }
    }
  }
  return created;
}

export async function addItems(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: NewItem[],
  idempotencyKey?: string | null,
) {
  const items = z.array(newItemSchema).min(1).max(100).parse(raw);
  const result = await runIdempotent(
    idempotencyKey,
    actor,
    "order.add_items",
    { orderId, version, items },
    async (tx) => {
      const order = await lockOrder(tx, actor.branchId, orderId, version);
      const ids = await insertItems(tx, actor, orderId, order.businessDay, items);
      await recalcOrder(tx, orderId);
      const warning = await checkOrderStock(tx, actor.branchId, orderId);
      return { itemIds: ids, version: order.version, ...(warning ? { warning } : {}) };
    },
  );
  notify(actor.branchId, orderId, result.version);
  return result;
}

export const customItemSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên món").max(200),
  price: z.number().int().min(0).max(1_000_000_000),
  quantity: qtySchema.default(1000),
  unit: z.string().trim().min(1).max(20).default("phần"),
  stationId: id.nullable().optional(),
  note: z.string().trim().max(255).nullable().optional(),
});

/**
 * Món ngoài thực đơn chỉ dùng cho đơn này (1A.5.12): cần quyền sửa giá tại thu ngân (hoặc PIN quản lý).
 * Thuế suất theo cài đặt chung; ghi nhật ký vì là giá do người bán tự nhập.
 */
export async function addCustomItem(
  actor: AuditActor,
  orderId: string,
  raw: z.input<typeof customItemSchema>,
  approvedBy: { id: string; name: string } | null,
  idempotencyKey?: string | null,
) {
  const input = customItemSchema.parse(raw);
  const result = await runIdempotent(
    idempotencyKey,
    actor,
    "order.custom_item",
    { orderId, input, approvedBy: approvedBy?.id },
    async (tx) => {
      const order = await lockOrder(tx, actor.branchId, orderId, null);
      if (input.stationId) {
        const st = await tx.station.findFirst({
          where: { id: input.stationId, branchId: actor.branchId, deletedAt: null },
        });
        if (!st) throw badRequest("Khu chế biến không còn");
      }
      const s = await pricingSettings(actor.branchId);
      const settings = await getSettings(actor.branchId);
      const edge = await tx.orderItem.aggregate({
        where: { orderId },
        _max: { sortOrder: true },
        _min: { sortOrder: true },
      });
      const item = await tx.orderItem.create({
        data: {
          orderId,
          name: input.name,
          unit: input.unit,
          unitPrice: input.price,
          quantity: milliToDecimalString(input.quantity),
          taxRateBp: resolveTaxRate(
            { taxRate: "DEFAULT", alcoholTobacco: false },
            s.tax,
            order.businessDay,
          ),
          stationId: input.stationId ?? null,
          note: input.note || null,
          createdBy: actor.userId,
          sortOrder: settings["order.newItemsFirst"]
            ? (edge._min.sortOrder ?? 0) - 1
            : (edge._max.sortOrder ?? 0) + 1,
        },
      });
      await writeAudit(tx, actor, {
        action: "order.price_edit",
        entityType: "order",
        entityId: orderId,
        entityLabel: `Đơn ${order.code} · ${input.name}`,
        after: { mon: input.name, gia: input.price, so_luong: input.quantity / 1000 },
        reason: "Món ngoài thực đơn",
        approvedBy,
        sensitive: true,
      });
      await recalcOrder(tx, orderId);
      return { itemIds: [item.id], version: order.version };
    },
  );
  notify(actor.branchId, orderId, result.version);
  return result;
}

/** Sửa dòng nháp: số lượng, ghi chú, ưu tiên, mang về. Dòng đã gửi bếp chỉ hủy được (KE-HOACH 5.2). */
export async function updateItem(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
  raw: z.input<typeof updateItemSchema>,
) {
  const input = updateItemSchema.parse(raw);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId } });
    if (item && (await isService(tx, item.id)))
      throw ruleViolation("Phiên tính giờ không thể đổi số lượng");
    if (!item || item.parentId) throw notFound("Không tìm thấy dòng món");
    if (item.status !== "DRAFT") {
      // Món đã gửi: chỉ đổi dấu ưu tiên, mang về; muốn bớt thì hủy món
      if (input.quantity !== undefined || input.note !== undefined)
        throw ruleViolation("Món đã gửi bếp, muốn bớt hoặc đổi thì hủy món");
    }
    if (
      input.quantity !== undefined &&
      item.byWeight &&
      !item.pendingWeight &&
      item.status !== "DRAFT"
    ) {
      throw ruleViolation("Món đã cân, sửa số cân bằng nút Nhập cân");
    }
    const data: Record<string, unknown> = {};
    if (input.quantity !== undefined) data.quantity = milliToDecimalString(input.quantity);
    if (input.note !== undefined) data.note = input.note || null;
    if (input.priority !== undefined) data.priority = input.priority;
    if (input.takeaway !== undefined) data.takeaway = input.takeaway;
    await tx.orderItem.update({ where: { id: itemId }, data });
    if (
      item.status === "DRAFT" &&
      (input.quantity !== undefined ||
        input.note !== undefined ||
        input.priority !== undefined ||
        input.takeaway !== undefined)
    ) {
      const children = await tx.orderItem.findMany({ where: { parentId: itemId } });
      for (const c of children) {
        const childData: Record<string, unknown> = {};
        if (input.quantity !== undefined) {
          const per = Math.round((toMilli(c.quantity) * 1000) / toMilli(item.quantity));
          childData.quantity = milliToDecimalString(Math.round((per * input.quantity) / 1000));
        }
        if (input.note !== undefined) childData.note = input.note || null;
        if (input.priority !== undefined) childData.priority = input.priority;
        if (input.takeaway !== undefined) childData.takeaway = input.takeaway;
        await tx.orderItem.update({ where: { id: c.id }, data: childData });
      }
      if (input.quantity !== undefined) await checkOrderStock(tx, actor.branchId, orderId);
    }
    await recalcOrder(tx, orderId);
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version);
  return result;
}

/** Xóa dòng nháp (chưa gửi bếp) tự do. */
export async function removeDraftItem(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
) {
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId, parentId: null } });
    if (!item) throw notFound("Không tìm thấy dòng món");
    if (item.status !== "DRAFT")
      throw ruleViolation("Món đã gửi bếp, muốn bỏ thì dùng Hủy món kèm lý do");
    if (await isService(tx, itemId)) throw ruleViolation("Gửi combo rồi chọn Hủy món kèm lý do");
    await tx.orderItem.deleteMany({ where: { parentId: itemId } });
    await tx.orderItem.delete({ where: { id: itemId } });
    await recalcOrder(tx, orderId);
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version);
  return result;
}

/**
 * Nhập cân thực tế cho món theo cân (1A.4.7). Món đã gửi bếp và đã cân mà cân lại nhẹ hơn thì cũng là bớt
 * món đã gửi (KE-HOACH 5.2): phải có lý do và người có quyền hủy món. Cân lần đầu, cân lại nặng hơn, món
 * còn nháp thì tự do.
 */
export async function setWeight(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
  weightRaw: number | string,
  reason?: string | null,
  approval: Approved = NOT_APPROVED,
) {
  const weight = toMilli(weightRaw);
  if (weight <= 0 || weight > 999_000) throw badRequest("Số cân không hợp lệ");
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId } });
    if (!item || !item.byWeight) throw badRequest("Món này không bán theo cân");
    if (item.status === "CANCELLED") throw ruleViolation("Món đã hủy");
    const less = item.pendingWeight ? 0 : toMilli(item.quantity) - weight;
    const reduced = less > 0 && item.status !== "DRAFT" && item.status !== "PENDING_CONFIRM";
    if (reduced) {
      if (!approval.allowed)
        throw new AppError(
          "APPROVAL_REQUIRED",
          `Món đã cân ${formatQty(toMilli(item.quantity))} ${item.unit}. Sửa nhẹ hơn cần quản lý duyệt bằng PIN tại quầy thu ngân.`,
          { permission: P.VOID_DISCOUNT },
        );
      if (!reason) throw badRequest("Phải nhập lý do cân lại nhẹ hơn");
    }
    const weighed = await tx.orderItem.update({
      where: { id: itemId },
      data: { quantity: milliToDecimalString(weight), pendingWeight: false },
    });
    if (weighed.status === "SENT" || weighed.status === "PREPARING") {
      await readyForPickup(tx, actor, await directItems(tx, actor.branchId, [weighed]));
    }
    await checkOrderStock(tx, actor.branchId, orderId);
    await writeAudit(tx, actor, {
      action: "order.weigh",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code} · ${item.name}`,
      before: { so_luong: Number(item.quantity), cho_can: item.pendingWeight },
      after: {
        so_luong: weight / 1000,
        ...(reduced ? { tien_giam: lineAmount(item.unitPrice + item.modifierTotal, less) } : {}),
      },
      ...(reduced ? { reason, approvedBy: approval.by, sensitive: true } : {}),
    });
    await recalcOrder(tx, orderId);
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version);
  return result;
}

// ───────────────────────────── Gửi bếp ─────────────────────────────

/** Gửi món (1A.4.13): món lấy trực tiếp chờ mang ra ngay, mỗi khu có món vẫn nhận phiếu. */
export async function sendToKitchen(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  idempotencyKey?: string | null,
) {
  const req = { orderId, version };
  const result = await runIdempotent(idempotencyKey, actor, "order.send", req, async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const r = await sendDraftsInTx(tx, actor, order);
    return { ...r, version: order.version };
  });
  if (result.ticketIds.length) await queueKitchenPrint(actor.branchId, result.ticketIds);
  notify(actor.branchId, orderId, result.version, true);
  return result;
}

/** Dùng chung cho gửi bếp, tự gửi khi in tạm tính hoặc thanh toán (1A.4.14). */
export async function sendDraftsInTx(
  tx: Tx,
  actor: AuditActor,
  order: { id: string; code: string },
  only?: string[],
) {
  const drafts = await tx.orderItem.findMany({
    where: {
      orderId: order.id,
      status: "DRAFT",
      ...(only ? { OR: [{ id: { in: only } }, { parentId: { in: only } }] } : {}),
    },
    orderBy: { sortOrder: "asc" },
  });
  if (drafts.length === 0) return { sent: 0, direct: 0, ticketIds: [] as string[] };
  const now = new Date();
  await tx.orderItem.updateMany({
    where: { id: { in: drafts.map((d) => d.id) } },
    data: { status: "SENT", sentAt: now },
  });
  const direct = await directItems(tx, actor.branchId, drafts);
  await readyForPickup(tx, actor, direct);
  const ticketIds = await createKitchenTickets(
    tx,
    actor,
    order.id,
    drafts.map((d) => d.id),
    "ORDER",
  );
  await writeAudit(tx, actor, {
    action: "order.send_kitchen",
    entityType: "order",
    entityId: order.id,
    entityLabel: `Đơn ${order.code}`,
    after: {
      mon: drafts
        .filter((d) => !d.parentId)
        .map((d) => `${Number(d.quantity)} ${d.name}`)
        .join(", "),
    },
  });
  return {
    sent: drafts.filter((d) => !d.parentId).length,
    direct: direct.filter((d) => !d.parentId).length,
    ticketIds,
  };
}

// ───────────────────────────── Hủy món, hủy đơn ─────────────────────────────

export const cancelItemSchema = z.object({
  quantity: qtySchema.optional(), // để trống là hủy cả dòng
  reason: z.string().trim().min(1, "Phải nhập lý do hủy").max(255),
});

/**
 * Hủy món đã gửi bếp (1A.4.15): bắt buộc lý do, quyền đã kiểm ở API (hoặc PIN quản lý),
 * tạo phiếu hủy cho bếp, ghi nhật ký. Hủy một phần số lượng thì tách dòng.
 */
export async function cancelItem(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
  raw: z.input<typeof cancelItemSchema>,
  approvedBy: { id: string; name: string } | null,
) {
  const input = cancelItemSchema.parse(raw);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const ticketIds = await voidLine(tx, actor, order, itemId, input, approvedBy, false);
    await recalcOrder(tx, orderId);
    return { version: order.version, ticketIds };
  });
  if (result.ticketIds.length) await queueKitchenPrint(actor.branchId, result.ticketIds);
  notify(actor.branchId, orderId, result.version);
  return { version: result.version };
}

async function voidLine(
  tx: Tx,
  actor: AuditActor,
  order: Awaited<ReturnType<typeof lockOrder>>,
  itemId: string,
  input: z.output<typeof cancelItemSchema>,
  approvedBy: { id: string; name: string } | null,
  soldOut: boolean,
) {
  const orderId = order.id;
  const item = await tx.orderItem.findFirst({
    where: { id: itemId, orderId, parentId: null },
    include: { children: true },
  });
  if (!item) throw notFound("Không tìm thấy dòng món");
  if (item.status === "CANCELLED") throw ruleViolation("Món đã hủy");
  if (item.status === "DRAFT") throw ruleViolation("Món chưa gửi bếp, xóa trực tiếp được");
  const total = toMilli(item.quantity) - toMilli(item.returnedQty);
  const qty = input.quantity ?? total;
  if (qty !== total && (await isService(tx, itemId)))
    throw ruleViolation("Chỉ hủy được cả dòng dịch vụ");
  await stopCancelled(tx, orderId, itemId);
  if (qty > total) throw badRequest("Số lượng hủy lớn hơn số đang có");
  if ((item.byWeight || item.children.length) && qty !== total)
    throw ruleViolation("Món theo cân và combo chỉ hủy được cả dòng");
  if (!soldOut)
    await wasteForOrder(tx, actor, order, "CANCEL", input.reason, [{ id: item.id, qty }]);
  let cancelledId = item.id;
  const cancelData = {
    status: "CANCELLED" as const,
    cancelReason: input.reason,
    cancelledBy: actor.userId,
    cancelApprovedBy: approvedBy?.id ?? null,
    cancelledAt: new Date(),
  };
  if (qty < total) {
    // Tách phần hủy thành dòng riêng, dòng gốc giữ phần còn lại; phần bếp đã xong không quá số còn lại
    const left = toMilli(item.quantity) - qty;
    const ready = Math.min(
      left,
      readyOf({
        status: item.status,
        quantity: toMilli(item.quantity),
        readyQty: toMilli(item.readyQty),
        servedQty: toMilli(item.servedQty),
      }),
    );
    await tx.orderItem.update({
      where: { id: item.id },
      data: {
        quantity: milliToDecimalString(left),
        readyQty: milliToDecimalString(ready),
        status: flowStatus(item.status, left, ready, Math.min(left, toMilli(item.servedQty))),
      },
    });
    const copy = await tx.orderItem.create({
      data: {
        orderId,
        productId: item.productId,
        variantId: item.variantId,
        splitFromId: item.id,
        name: item.name,
        unit: item.unit,
        unitPrice: item.unitPrice,
        quantity: milliToDecimalString(qty),
        modifierTotal: item.modifierTotal,
        taxRateCode: item.taxRateCode,
        taxRateBp: item.taxRateBp,
        stationId: item.stationId,
        note: item.note,
        kitchenTicketId: item.kitchenTicketId,
        sentAt: item.sentAt,
        sortOrder: item.sortOrder,
        createdBy: item.createdBy,
        ...cancelData,
      },
    });
    const mods = await tx.orderItemModifier.findMany({ where: { itemId: item.id } });
    if (mods.length)
      await tx.orderItemModifier.createMany({
        data: mods.map((m) => ({
          modifierId: m.modifierId,
          groupName: m.groupName,
          name: m.name,
          price: m.price,
          quantity: m.quantity,
          itemId: copy.id,
        })),
      });
    cancelledId = copy.id;
  } else {
    await tx.orderItem.update({ where: { id: item.id }, data: cancelData });
    await tx.orderItem.updateMany({ where: { parentId: item.id }, data: cancelData });
  }
  const ticketIds = await createKitchenTickets(
    tx,
    actor,
    orderId,
    item.children.length ? item.children.map((c) => c.id) : [cancelledId],
    "CANCEL",
    input.reason,
  );
  await writeAudit(tx, actor, {
    action: "order.item_void",
    entityType: "order",
    entityId: orderId,
    entityLabel: `Đơn ${order.code} · ${item.name}`,
    before: { so_luong: total / 1000 },
    after: { so_luong: (total - qty) / 1000, huy: qty / 1000 },
    reason: input.reason,
    approvedBy,
    sensitive: true,
  });

  return ticketIds;
}

export const waiterEdit = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("note"),
    orderId: id,
    version: z.number().int().nonnegative(),
    note: z.string().trim().max(500),
  }),
  z.object({
    action: z.literal("replace"),
    orderId: id,
    version: z.number().int().nonnegative(),
    itemId: id,
    item: newItemSchema,
  }),
]);
/** Bỏ dòng cũ và ghi món nháp mới trong cùng giao dịch, không trừ kho món bếp báo hết. */
export async function editWaiterOrder(
  actor: AuditActor,
  cmd: z.output<typeof waiterEdit>,
  key: string,
  approvedBy: { id: string; name: string } | null,
) {
  const { branchId } = actor,
    { orderId, version } = cmd;
  const result = await runIdempotent(key, actor, "order.waiter_edit", cmd, async (tx) => {
    const order = await lockOrder(tx, branchId, orderId, version);
    let ticketIds: string[] = [];
    if (cmd.action === "note") {
      await tx.order.update({ where: { id: orderId }, data: { note: cmd.note || null } });
      await writeAudit(tx, actor, {
        action: "order.note",
        entityType: "order",
        entityId: orderId,
        before: { note: order.note },
        after: { note: cmd.note },
      });
    } else {
      const line = await tx.orderItem.findFirst({
        where: { orderId, id: cmd.itemId, parentId: null },
        include: { children: true },
      });
      if (
        !line ||
        !["SENT", "PREPARING", "DRAFT"].includes(line.status) ||
        [line, ...line.children].some(
          (i) =>
            Number(i.servedQty) ||
            Number(i.returnedQty) ||
            Number(i.readyQty) ||
            i.status === "READY",
        ) ||
        (await isService(tx, cmd.itemId))
      )
        throw ruleViolation("Chỉ đổi món chưa làm xong và chưa mang ra.");
      const missing = await tx.product.findFirst({
        where: {
          branchId,
          id: { in: [line, ...line.children].flatMap((i) => i.productId ?? []) },
          soldOutUntil: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!missing || cmd.item.productId === line.productId)
        throw ruleViolation("Chọn món khác cho dòng bếp đang báo hết.");
      if (line.status === "DRAFT") {
        await tx.orderItem.deleteMany({ where: { parentId: line.id } });
        await tx.orderItem.delete({ where: { id: line.id } });
      } else {
        if (!approvedBy) throw ruleViolation("Cần quản lý duyệt đổi món đã gửi bếp.");
        ticketIds = await voidLine(
          tx,
          actor,
          order,
          line.id,
          { reason: "Đổi món do bếp báo hết" },
          approvedBy,
          true,
        );
      }
      const ids = await insertItems(tx, actor, orderId, order.businessDay, [cmd.item]);
      await recalcOrder(tx, orderId);
      await checkOrderStock(tx, branchId, orderId);
      await writeAudit(tx, actor, {
        action: "order.replace_sold_out",
        entityType: "order",
        entityId: orderId,
        before: { itemId: line.id, name: line.name },
        after: { ids, productId: cmd.item.productId },
        approvedBy,
      });
    }
    return { version: order.version, ticketIds };
  });
  if (result.ticketIds.length) await queueKitchenPrint(branchId, result.ticketIds);
  notify(branchId, orderId, result.version);
  return { version: result.version };
}

export async function orderHasSentItems(orderId: string) {
  return (
    (await prisma.orderItem.count({
      where: { orderId, status: { in: ["SENT", "PREPARING", "READY", "SERVED"] } },
    })) > 0
  );
}

/** Hủy đơn chưa thanh toán (1A.4.17): lý do, quyền, nhật ký; bàn trở về trống. */
export async function cancelOrder(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  reason: string,
  approvedBy: { id: string; name: string } | null,
) {
  if (!reason.trim()) throw badRequest("Phải nhập lý do hủy đơn");
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);

    if (order.paidTotal > 0)
      throw ruleViolation("Đơn đã thu tiền, không hủy được. Dùng chức năng hoàn tiền.");
    // Nhận nhầm bàn: trả phiếu và toàn bộ tiền cọc về lịch để có thể nhận lại hoặc hủy đặt.
    const booking = await tx.reservation.findUnique({ where: { orderId } });
    if (booking) {
      await tx.reservation.update({
        where: { id: booking.id },
        data: { orderId: null, status: "BOOKED" },
      });
      await writeAudit(tx, actor, {
        action: "reservation.reopen",
        entityType: "reservation",
        entityId: booking.id,
        before: { orderId },
        reason,
      });
    }
    await wasteForOrder(tx, actor, order, "CANCEL", reason);
    await stopCancelled(tx, orderId);
    await tx.onlineOrder.updateMany({
      where: { branchId: actor.branchId, orderId },
      data: { status: "CANCELLED", reason: "Quán đã hủy đơn" },
    });
    const sent = await tx.orderItem.findMany({
      where: { orderId, status: { in: ["SENT", "PREPARING", "READY"] } },
    });
    const now = new Date();
    await tx.orderItem.updateMany({
      where: { orderId, status: { not: "CANCELLED" } },
      data: {
        status: "CANCELLED",
        cancelReason: reason,
        cancelledBy: actor.userId,
        cancelApprovedBy: approvedBy?.id ?? null,
        cancelledAt: now,
      },
    });
    const ticketIds = sent.length
      ? await createKitchenTickets(
          tx,
          actor,
          orderId,
          sent.map((s) => s.id),
          "CANCEL",
          reason,
        )
      : [];
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: "CANCELLED",
        cancelReason: reason,
        cancelledBy: actor.userId,
        cancelledAt: now,
      },
    });
    await tx.orderTable.updateMany({
      where: { orderId, releasedAt: null },
      data: { releasedAt: now },
    });
    await closePaymentRequest(tx, order.id, "CANCELLED");
    await eventMessage(tx, actor.branchId, "VOID", order.id, { mã: order.code });
    await writeAudit(tx, actor, {
      action: "order.cancel",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { tong: order.total },
      reason,
      approvedBy,
      sensitive: true,
    });
    await recalcOrder(tx, orderId);
    return { version: order.version, ticketIds };
  });
  if (result.ticketIds.length) await queueKitchenPrint(actor.branchId, result.ticketIds);
  notify(actor.branchId, orderId, result.version, true);
  return { version: result.version };
}

// ───────────────────────────── Ra món, kiểm đồ, nhắc bếp ─────────────────────────────

/** Trả món cho khách theo số lượng (1A.4.18). */
export async function serveItem(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
  qtyRaw?: number | string,
) {
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId } });
    if (!item) throw notFound("Không tìm thấy dòng món");
    if (!["SENT", "PREPARING", "READY", "SERVED"].includes(item.status))
      throw ruleViolation("Món chưa gửi bếp hoặc đã hủy");
    if (item.pendingWeight) throw ruleViolation("Cần nhập cân trước khi mang món ra");
    const total = toMilli(item.quantity);
    if (toMilli(item.returnedQty) >= total) throw ruleViolation("Khách đã trả hết món này");
    const served = Math.min(
      total,
      toMilli(item.servedQty) + (qtyRaw === undefined ? total : toMilli(qtyRaw)),
    );
    // Mang ra trước khi bếp báo xong thì phần đó coi như bếp đã xong (KE-HOACH 5.2 màn hình bếp)
    const ready = Math.max(
      served,
      readyOf({
        status: item.status,
        quantity: total,
        readyQty: toMilli(item.readyQty),
        servedQty: toMilli(item.servedQty),
      }),
    );
    await tx.orderItem.update({
      where: { id: itemId },
      data: {
        servedQty: milliToDecimalString(served),
        readyQty: milliToDecimalString(ready),
        status: item.status === "SERVED" ? "SERVED" : flowStatus(item.status, total, ready, served),
      },
    });
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version);
  return result;
}

/**
 * Kiểm đồ (1A.4.19): khách trả lại trước thanh toán, tính lại tiền, ghi nhật ký.
 * Đồ lấy trực tiếp (nước đóng chai, bia lon, khăn lạnh) trả lại được ngay. Món qua bếp bị trừ tiền thì
 * cũng là bỏ món đã gửi bếp (KE-HOACH 5.2): chỉ nhận phần đã mang ra, phải có lý do và người có quyền
 * hủy món. Phần chưa mang ra dùng Hủy món để bếp nhận phiếu hủy.
 */
export async function returnItem(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  itemId: string,
  qtyRaw: number | string,
  reason?: string | null,
  restock = true,
  approval: Approved = NOT_APPROVED,
) {
  const qty = toMilli(qtyRaw);
  if (qty <= 0) throw badRequest("Số lượng trả lại không hợp lệ");
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const item = await tx.orderItem.findFirst({ where: { id: itemId, orderId, parentId: null } });
    if (!item || item.status === "CANCELLED") throw notFound("Không tìm thấy dòng món");
    if (await isService(tx, itemId)) throw ruleViolation("Không trả lẻ dịch vụ");
    if (item.byWeight) throw ruleViolation("Món theo cân không kiểm đồ được, sửa bằng nhập cân");
    if (item.status === "DRAFT" || item.status === "PENDING_CONFIRM")
      throw ruleViolation("Món chưa gửi bếp, sửa số lượng hoặc xóa trực tiếp được");
    const left = toMilli(item.quantity) - toMilli(item.returnedQty);
    if (qty > left) throw badRequest(`Chỉ còn ${left / 1000} ${item.unit} để trả lại`);
    const viaKitchen = !(await directItems(tx, actor.branchId, [item])).length;
    if (viaKitchen) {
      if (qty > toMilli(item.servedQty) - toMilli(item.returnedQty))
        throw ruleViolation(
          "Món chưa mang ra thì dùng Hủy món kèm lý do, bếp sẽ nhận phiếu hủy. Món đã ra rồi thì bấm Đã mang ra trước.",
        );
      if (!approval.allowed)
        throw new AppError(
          "APPROVAL_REQUIRED",
          "Trả lại món bếp đã làm cần quản lý duyệt bằng PIN tại quầy thu ngân.",
          { permission: P.VOID_DISCOUNT },
        );
      if (!reason) throw badRequest("Phải nhập lý do khách trả món");
    }
    await tx.orderItem.update({
      where: { id: itemId },
      data: { returnedQty: milliToDecimalString(toMilli(item.returnedQty) + qty) },
    });
    const returned = await tx.itemReturn.create({
      data: {
        restock,
        orderId,
        itemId,
        quantity: milliToDecimalString(qty),
        reason: reason || null,
        createdBy: actor.userId,
      },
    });
    if (!restock)
      await wasteForOrder(
        tx,
        actor,
        order,
        "CHECK",
        reason || "Kiểm đồ, không nhập lại",
        [{ id: itemId, qty }],
        returned.id,
      );
    await writeAudit(tx, actor, {
      action: "order.item_return",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code} · ${item.name}`,
      before: { so_luong: left / 1000 },
      after: { tra_lai: qty / 1000, con_tinh_tien: (left - qty) / 1000 },
      reason: reason || null,
      ...(viaKitchen ? { approvedBy: approval.by, sensitive: true } : {}),
    });
    await recalcOrder(tx, orderId);
    return { version: order.version };
  });
  notify(actor.branchId, orderId, result.version);
  return result;
}

/** Nhắc bếp món làm lâu (1A.4.21): in phiếu nhắc cho khu có món. */
export async function remindKitchen(actor: AuditActor, orderId: string, itemIds: string[]) {
  const ticketIds = await transaction(async (tx) => {
    const pending = await tx.orderItem.findMany({
      where: {
        id: { in: itemIds },
        orderId,
        order: { branchId: actor.branchId },
        status: { in: ["SENT", "PREPARING"] },
      },
    });
    const direct = new Set((await directItems(tx, actor.branchId, pending)).map((i) => i.id));
    const manual = await manualServiceIds(tx, actor.branchId, pending);
    const items = pending.filter((i) => !direct.has(i.id) && !manual.has(i.id));
    if (items.length === 0) throw ruleViolation("Không có món đang chờ bếp để nhắc");
    // Màn bếp đưa món được nhắc lên đầu khi xem theo ưu tiên (2.3.2)
    await tx.orderItem.updateMany({
      where: { id: { in: items.map((i) => i.id) } },
      data: { remindedAt: new Date() },
    });
    return createKitchenTickets(
      tx,
      actor,
      orderId,
      items.map((i) => i.id),
      "REMIND",
    );
  });
  await queueKitchenPrint(actor.branchId, ticketIds);
  return { tickets: ticketIds.length };
}

/** Đơn chỉ thanh toán được khi không còn món chờ cân (KE-HOACH 5.1, T1A.5). */
export async function paymentBlockers(orderId: string): Promise<string[]> {
  const pending = await prisma.orderItem.findMany({
    where: { orderId, pendingWeight: true, status: { in: [...OPEN_STATUSES] } },
    select: { name: true },
  });
  return pending.map((p) => `${p.name} chưa nhập cân`);
}
export async function chooseBenefits(
  actor: AuditActor,
  orderId: string,
  version: number,
  choice: z.output<typeof choiceSchema>,
  addGift?: string,
) {
  const result = await transaction(async (tx) => {
    const o = await lockOrder(tx, actor.branchId, orderId, version);
    if (o.paidTotal) throw ruleViolation("Đã thu một phần, không đổi được ưu đãi");
    await tx.order.update({ where: { id: orderId }, data: { promotionChoice: choice } });
    const recalculate = async () => {
      await recalcOrder(tx, orderId, true);
      const saved = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      return saved.benefits as unknown as Benefits | null;
    };
    let b = await recalculate();
    if (addGift) {
      const gift = b?.matches.find((m) => m.id === addGift);
      if (!choice.gift || !gift?.giftMissing || !gift.giftIds.includes(choice.gift))
        throw ruleViolation("Kiểm tra lại món tặng đã chọn");
      await insertItems(tx, actor, orderId, o.businessDay, [
        { productId: choice.gift, quantity: gift.giftMissing },
      ]);
      b = await recalculate();
      if (!b?.applied.some((m) => m.id === addGift))
        throw ruleViolation("Không thể áp dụng khuyến mại, chưa thêm món tặng");
    }
    if (choice.code && !b?.applied.some((p) => p.codeId))
      throw ruleViolation(
        b?.matches.find((p) => p.codeId)?.reason || "Đơn chưa đủ điều kiện sử dụng mã",
      );
    await writeAudit(tx, actor, {
      action: "order.promotion",
      entityType: "order",
      entityId: orderId,
      after: { ...choice, addGift: addGift ?? null },
    });
    return { version: o.version };
  });
  notify(actor.branchId, orderId, result.version);
  return result;
}
