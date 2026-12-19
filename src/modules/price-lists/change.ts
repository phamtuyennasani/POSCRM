import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { AppError, badRequest, notFound } from "@/lib/errors";
import { lineAmount, toMilli } from "@/lib/quantity";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { P } from "@/modules/auth/permissions";
import { lockOrder, notify, recalcOrder } from "@/modules/orders/orders";
import { linePrice, pricesIn, pricingContext } from "./order-pricing";
import { classifyChoice, resolvePriceList, type StoredChoice } from "./shared";

// Thu ngân đổi bảng giá cho đơn (2.6.4, quyết định 73).

export const orderPriceListSchema = z.object({
  // "auto": theo quy tắc tự áp; "listed": giá niêm yết; còn lại là mã bảng giá
  choice: z.union([z.enum(["auto", "listed"]), z.string().length(26)]),
  // Tính lại cả món đã gọi, hay chỉ áp cho món gọi thêm
  reprice: z.boolean().default(true),
});
type ChoiceInput = z.input<typeof orderPriceListSchema>;

/** Lựa chọn này có phải đổi giá (cần quyền sửa giá hoặc PIN quản lý) không. API hỏi trước khi duyệt. */
export async function choiceNeedsApproval(branchId: string, orderId: string, raw: ChoiceInput) {
  const { choice } = orderPriceListSchema.parse(raw);
  if (choice === "auto") return false;
  const order = await prisma.order.findFirst({ where: { id: orderId, branchId } });
  if (!order) throw notFound("Không tìm thấy đơn");
  const { lists, ctx } = await pricingContext(prisma, orderId, new Date());
  const { matches } = resolvePriceList(lists, ctx);
  return classifyChoice(matches, choice === "listed" ? null : choice).needsApproval;
}

/**
 * Đổi bảng giá cho đơn (2.6.4, quyết định 73). `approval` có giá trị khi người đang dùng đủ quyền sửa
 * giá hoặc quản lý đã nhập PIN. Món đã sửa giá tay, món ngoài thực đơn giữ nguyên giá.
 */
export async function setOrderPriceList(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: ChoiceInput,
  approval: { by: { id: string; name: string } | null } | null,
) {
  const input = orderPriceListSchema.parse(raw);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    const { lists, choice, ctx } = await pricingContext(tx, orderId, new Date());
    const before = resolvePriceList(lists, ctx, choice);
    const wantedId = input.choice === "auto" || input.choice === "listed" ? null : input.choice;
    if (wantedId && !lists.some((l) => l.id === wantedId))
      throw badRequest("Bảng giá không còn dùng");
    const picked =
      input.choice === "auto"
        ? { mode: "AUTO" as const, needsApproval: false }
        : classifyChoice(before.matches, wantedId);
    // Bảng vừa hết khớp giữa lúc xem và lúc bấm: hỏi PIN thay vì đổi giá âm thầm
    if (picked.needsApproval && !approval)
      throw new AppError("APPROVAL_REQUIRED", "Cần quản lý nhập PIN để duyệt thao tác này", {
        permission: P.PRICE_EDIT,
      });
    const stored: StoredChoice = {
      mode: picked.mode,
      listId: picked.mode === "AUTO" ? null : wantedId,
    };
    await tx.order.update({
      where: { id: orderId },
      data: { priceListMode: stored.mode, priceListId: stored.listId },
    });
    const { current } = resolvePriceList(lists, ctx, stored);
    const repriced = input.reprice ? await repriceItems(tx, orderId, current?.id ?? null) : 0;
    const totals = await recalcOrder(tx, orderId);
    await writeAudit(tx, actor, {
      action: "order.price_list",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { bang_gia: before.current?.name ?? "Giá niêm yết", tong: order.total },
      after: {
        bang_gia: `${current?.name ?? "Giá niêm yết"}${stored.mode === "AUTO" ? " (tự động)" : ""}`,
        tinh_lai: input.reprice ? `${repriced} món đổi giá` : "chỉ món gọi thêm",
        tong: totals.total,
      },
      approvedBy: picked.needsApproval ? (approval?.by ?? null) : null,
      sensitive: picked.needsApproval,
    });
    return { version: order.version, repriced };
  });
  notify(actor.branchId, orderId, result.version, true);
  return result;
}

/** Tính lại giá các món đã gọi theo một bảng giá; trả về số dòng đổi giá. */
export async function repriceItems(tx: Tx, orderId: string, listId: string | null) {
  const items = await tx.orderItem.findMany({
    where: {
      orderId,
      parentId: null,
      productId: { not: null },
      originalPrice: null,
      timeSession: null,
      buffetTicket: null,
      status: { not: "CANCELLED" },
    },
  });
  const prices = await pricesIn(
    tx,
    listId,
    items.map((i) => i.variantId ?? i.productId!),
  );
  let changed = 0;
  for (const i of items) {
    // Giá niêm yết lúc gọi, không lấy giá niêm yết hiện tại: đổi bảng giá không kéo theo giá mới sửa
    const p = linePrice(prices, listId, {
      id: i.variantId ?? i.productId!,
      price: i.listedPrice ?? i.unitPrice,
    });
    if (p.unitPrice === i.unitPrice && p.priceListId === i.priceListId) continue;
    const gross = lineAmount(
      p.unitPrice + i.modifierTotal,
      Math.max(0, toMilli(i.quantity) - toMilli(i.returnedQty)),
    );
    await tx.orderItem.update({
      where: { id: i.id },
      data: {
        ...p,
        // Giảm theo số tiền không được vượt thành tiền mới
        ...(i.discountRate == null && i.discount > gross ? { discount: gross } : {}),
      },
    });
    if (p.unitPrice !== i.unitPrice) changed += 1;
  }
  return changed;
}
