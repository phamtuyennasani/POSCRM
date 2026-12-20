import "server-only";
import type { Tx } from "@/lib/db";

// Luôn kết thúc cùng transaction với đơn. Không phát sinh khoản thu tại đây.
export async function closePaymentRequest(
  tx: Tx,
  orderId: string,
  status: "PAID" | "CANCELLED" | "MERGED",
) {
  await tx.paymentRequest.updateMany({
    where: { activeOrderId: orderId },
    data: { status, activeOrderId: null, closedAt: new Date() },
  });
}

export const activePaymentRequest = {
  where: { activeOrderId: { not: null } },
  select: {
    id: true,
    method: true,
    invoice: true,
    status: true,
    createdAt: true,
    requestedBy: true,
  },
  take: 1,
} as const;
export function requestView(
  row:
    | {
        id: string;
        method: string;
        invoice: boolean;
        status: string;
        createdAt: Date;
        requestedBy: string;
      }
    | undefined,
  userId?: string | null,
) {
  if (!row) return null;
  return {
    id: row.id,
    method: row.method,
    invoice: row.invoice,
    status: row.status,
    at: row.createdAt.toISOString(),
    mine: row.requestedBy === userId,
  };
}
