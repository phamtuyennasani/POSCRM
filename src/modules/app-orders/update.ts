import "server-only";
import type { z } from "zod";
import { transaction } from "@/lib/db";
import { ruleViolation } from "@/lib/errors";
import { formatMoney } from "@/lib/format";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { queueKitchenPrint } from "@/modules/orders/kitchen";
import { appOrderName } from "@/modules/orders/label";
import { lockOrder, notify, recalcOrder } from "@/modules/orders/orders";
import { kitchenNotice, noticeOn, pendingParents } from "@/modules/orders/table-ops";
import { repriceItems } from "@/modules/price-lists/change";
import { pricingContext } from "@/modules/price-lists/order-pricing";
import { resolvePriceList } from "@/modules/price-lists/shared";
import { appOrderFields } from "./fields";
import { appOrderSchema } from "./shared";

/**
 * Sửa app, mã đơn khi nhập nhầm (2.7.1, quyết định 78): đơn còn mở và chưa thu tiền. Đổi app thì chụp lại
 * chiết khấu, phí của app mới và tính lại giá món theo bảng giá của app đó; món đã sửa giá tay giữ nguyên.
 */
export async function updateAppOrder(
  actor: AuditActor,
  orderId: string,
  version: number | null,
  raw: z.input<typeof appOrderSchema>,
) {
  const input = appOrderSchema.parse(raw);
  const notice = await noticeOn(actor.branchId, undefined);
  const result = await transaction(async (tx) => {
    const order = await lockOrder(tx, actor.branchId, orderId, version);
    if (!order.appOrderCode) throw ruleViolation("Đơn này không phải đơn từ app");
    if (order.paidTotal > 0)
      throw ruleViolation(
        `Đơn đã thu ${formatMoney(order.paidTotal)}đ nên không sửa được app, mã đơn. Hủy khoản đã thu trước.`,
      );
    const newChannel = input.channelId !== order.channelId;
    if (!newChannel && input.appOrderCode === order.appOrderCode)
      return { version: order.version, repriced: 0, ticketIds: [] as string[] };
    const before = appOrderName(order)!;
    const fields = await appOrderFields(tx, actor.branchId, order.businessDay, input, {
      orderId,
      channelId: order.channelId,
    });
    await tx.order.update({
      where: { id: orderId },
      data: newChannel
        ? { ...fields, priceListMode: "AUTO", priceListId: null }
        : // Sửa mã đơn thì giữ chiết khấu, phí đã chụp lúc nhập
          { appOrderCode: fields.appOrderCode },
    });
    let repriced = 0;
    let total = order.total;
    if (newChannel) {
      const { lists, choice, ctx } = await pricingContext(tx, orderId, new Date());
      const { current } = resolvePriceList(lists, ctx, choice);
      repriced = await repriceItems(tx, orderId, current?.id ?? null);
      total = (await recalcOrder(tx, orderId)).total;
    }
    const after = appOrderName({
      channelName: newChannel ? fields.channelName : order.channelName,
      appOrderCode: fields.appOrderCode,
    })!;
    // Phiếu bếp đã in mang mã cũ: báo bếp để dán đúng túi
    const ticketIds = notice
      ? await kitchenNotice(
          tx,
          actor,
          orderId,
          await pendingParents(tx, orderId),
          `${before} đổi thành ${after}`,
        )
      : [];
    await writeAudit(tx, actor, {
      action: "order.app_code",
      entityType: "order",
      entityId: orderId,
      entityLabel: `Đơn ${order.code}`,
      before: { don_app: before, tong: order.total },
      after: {
        don_app: after,
        ...(newChannel ? { tinh_lai: `${repriced} món đổi giá` } : {}),
        tong: total,
      },
    });
    return { version: order.version, repriced, ticketIds };
  });
  await queueKitchenPrint(actor.branchId, result.ticketIds);
  notify(actor.branchId, orderId, result.version, true);
  return { version: result.version, repriced: result.repriced };
}
