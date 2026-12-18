import "server-only";
import type { Tx } from "@/lib/db";
import { badRequest, conflict } from "@/lib/errors";

/**
 * Thông tin app ghi vào đơn (2.7.1, 2.7.3): tên app, mã đơn, % chiết khấu, phí chụp lại lúc nhập.
 * Khóa kênh trước khi dò trùng để hai máy nhập cùng một mã cùng lúc thì máy sau bị chặn.
 */
export async function appOrderFields(
  tx: Tx,
  branchId: string,
  businessDay: string,
  input: { channelId: string; appOrderCode: string },
  // Sửa đơn đã nhập: bỏ qua chính đơn đó; giữ nguyên app thì app ngừng dùng vẫn sửa được mã
  editing?: { orderId: string; channelId: string | null },
) {
  await tx.$queryRaw`SELECT id FROM sales_channels WHERE id = ${input.channelId} FOR UPDATE`;
  const channel = await tx.salesChannel.findFirst({
    where: { id: input.channelId, branchId, kind: "APP", deletedAt: null },
  });
  if (!channel || (!channel.active && editing?.channelId !== channel.id))
    throw badRequest("App này không còn dùng, chọn app khác");
  const same = await tx.order.findFirst({
    where: {
      branchId,
      channelId: channel.id,
      appOrderCode: input.appOrderCode,
      businessDay,
      status: { notIn: ["CANCELLED", "MERGED"] },
      ...(editing ? { id: { not: editing.orderId } } : {}),
    },
    select: { id: true, code: true, status: true },
  });
  if (same)
    throw conflict(
      `Mã ${input.appOrderCode} của ${channel.name} đã nhập hôm nay (đơn ${same.code}${
        same.status === "COMPLETED" ? ", đã thu đủ" : ""
      })`,
      { orderId: same.id, code: same.code, open: same.status === "OPEN" },
    );
  return {
    channelId: channel.id,
    channelName: channel.name,
    appOrderCode: input.appOrderCode,
    commissionBp: channel.commissionBp,
    feePerOrder: channel.feePerOrder,
  };
}
