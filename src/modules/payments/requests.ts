import "server-only";
import { versionConflict } from "@/modules/orders/orders";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { badRequest, forbidden, notFound, ruleViolation } from "@/lib/errors";
import { runIdempotent } from "@/modules/system/idempotency";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import { closePaymentRequest } from "./request-state";

const id = z.string().length(26);
export const requestCommand = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    orderId: id,
    version: z.number().int().nonnegative(),
    method: z.enum(["CASH", "BANK", "CARD"]),
    invoice: z.boolean(),
  }),
  z.object({ action: z.literal("cancel"), orderId: id, id }),
  z.object({ action: z.literal("accept"), orderId: id, id }),
]);

export async function updatePaymentRequest(
  actor: AuditActor,
  cmd: z.infer<typeof requestCommand>,
  key: string,
) {
  const { branchId, userId } = actor;
  if (!userId) throw forbidden();
  const { orderId } = cmd;
  const result = await runIdempotent(key, actor, "order.paymentRequest", cmd, async (tx) => {
    // Cùng thứ tự khóa với thu tiền. Việc nhận yêu cầu không làm đổi phiên bản tính tiền.
    await tx.$queryRaw`SELECT id FROM orders WHERE branch_id=${branchId} AND id=${orderId} FOR UPDATE`;
    const order = await tx.order.findFirst({ where: { id: orderId, branchId } });
    if (!order) throw notFound("Không tìm thấy đơn tại chi nhánh này.");
    if (order.status !== "OPEN" || order.paymentStatus === "PAID" || order.type !== "DINE_IN")
      throw ruleViolation("Chỉ gọi thanh toán cho đơn tại bàn đang mở.");
    const current = await tx.paymentRequest.findUnique({ where: { activeOrderId: orderId } });
    let result: { id: string; status: string };
    if (cmd.action === "create") {
      if (order.version !== cmd.version) throw versionConflict();
      if (current) throw ruleViolation("Bàn này đã gọi thanh toán. Kiểm tra trạng thái trên đơn.");
      const items = await tx.orderItem.findMany({
        where: { orderId, status: { not: "CANCELLED" } },
        select: { status: true, pendingWeight: true },
      });
      if (
        !items.length ||
        items.some((i) => i.status === "DRAFT" || i.status === "PENDING_CONFIRM" || i.pendingWeight)
      )
        throw ruleViolation("Cần chốt món và nhập đủ cân trước khi gọi thanh toán.");
      if (!(await tx.paymentMethod.count({ where: { branchId, kind: cmd.method, active: true } })))
        throw badRequest("Hình thức thanh toán đã tắt tại quán.");
      result = await tx.paymentRequest.create({
        data: {
          branchId,
          orderId,
          activeOrderId: orderId,
          requestedBy: userId,
          method: cmd.method,
          invoice: cmd.invoice,
        },
        select: { id: true, status: true },
      });
    } else {
      if (!current || current.id !== cmd.id || current.branchId !== branchId)
        throw ruleViolation("Yêu cầu đã kết thúc. Vui lòng tải lại đơn.");
      if (cmd.action === "cancel") {
        if (current.requestedBy !== userId) throw forbidden("Chỉ người gửi được hủy yêu cầu.");
        if (current.status !== "PENDING")
          throw ruleViolation("Thu ngân đã nhận yêu cầu. Vui lòng liên hệ quầy.");
        await closePaymentRequest(tx, orderId, "CANCELLED");
        result = { id: current.id, status: "CANCELLED" };
      } else {
        if (current.status === "ACCEPTED") return { id: current.id, status: current.status };
        result = await tx.paymentRequest.update({
          where: { id: cmd.id },
          data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedBy: userId },
          select: { id: true, status: true },
        });
      }
    }
    await writeAudit(tx, actor, {
      action: "payment_request." + cmd.action,
      entityType: "payment_request",
      entityId: result.id,
      entityLabel: order.code,
      after: cmd,
    });
    return result;
  });
  publish({ type: "payment.request", branchId, data: { orderId } });
  return result;
}

export async function serviceReceipts(branchId: string, userId: string) {
  const since = new Date(Date.now() - 86400000);
  const rows = await prisma.paymentRequest.findMany({
    where: {
      branchId,
      requestedBy: userId,
      OR: [{ acceptedAt: { gte: since } }, { closedAt: { gte: since } }],
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { order: { select: { code: true, status: true } } },
  });
  return rows
    .flatMap((r) => {
      const notice = (status: string, title: string, date: Date) => ({
        id: r.id + "-" + status,
        kind: "PAYMENT_" + status,
        title,
        body: r.order.code,
        at: date.toISOString(),
        orderId: r.orderId,
        orderOpen: r.order.status === "OPEN",
        status: "info",
      });
      return [
        ...(r.acceptedAt && r.acceptedAt >= since
          ? [notice("ACCEPTED", "Thu ngân đã nhận yêu cầu", r.acceptedAt)]
          : []),
        ...(r.closedAt && r.closedAt >= since
          ? [
              notice(
                r.status,
                r.status === "PAID"
                  ? "Đã thu xong"
                  : r.status === "MERGED"
                    ? "Đơn đã ghép, yêu cầu đã đóng"
                    : "Yêu cầu đã hủy",
                r.closedAt,
              ),
            ]
          : []),
      ];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
