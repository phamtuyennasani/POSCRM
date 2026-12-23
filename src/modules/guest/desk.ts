import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { creditReasonText } from "@/modules/payments/credit-labels";
import { transferTarget } from "@/modules/payments/transfer";
import { pendingRequests } from "@/modules/guest/requests";
import { reservation } from "@/modules/guest/forms";
import { creditOrder, orderReason, unlinkedPayments } from "@/modules/guest/credit";
import type { BankCredit } from "@/generated/prisma/client";

const WAITING = ["MATCHED", "UNMATCHED"];

/** Khoản tiền về cho màn thu ngân, kèm lý do chưa tự ghi thu và cách xử lý được. */
async function creditViews(branchId: string, rows: BankCredit[]) {
  const waiting = rows.filter((r) => WAITING.includes(r.status));
  const ids = [...new Set(rows.flatMap((r) => (r.orderId ? [r.orderId] : [])))];
  const [manual, orders] = await Promise.all([
    unlinkedPayments(prisma, branchId, waiting),
    prisma.order.findMany({
      where: { branchId, id: { in: ids } },
      select: creditOrder,
    }),
  ]);
  const byId = new Map(orders.map((o) => [o.id, o]));
  return rows.map((r) => {
    const waiting = WAITING.includes(r.status);
    const order = r.orderId ? byId.get(r.orderId) : undefined;
    // Đơn có thể đã đổi từ lúc tiền về (thu tay, sửa món, hủy), nên xét lại theo đơn hiện tại
    const now = order && waiting ? orderReason(order, r.amount) : null;
    const kept = r.reason === "NO_BRANCH" || r.reason === "VOIDED" ? r.reason : null;
    const reason = !waiting || !order ? r.reason : order.status === "OPEN" ? (kept ?? now) : now;
    return {
      id: r.id,
      memo: r.memo,
      amount: r.amount,
      applied: r.applied,
      status: waiting && order ? (reason ? "UNMATCHED" : "MATCHED") : r.status,
      orderId: r.orderId,
      orderCode: order?.code ?? null,
      bankRef: r.bankRef,
      waiting,
      // Đang chờ: lý do theo đơn hiện tại. Xử lý rồi: lời ghi lúc xử lý, ví dụ lý do đóng
      why:
        waiting && reason
          ? creditReasonText(reason)
          : (r.note ?? (waiting ? null : creditReasonText(reason))),
      // Thu ngân đã tự bấm "Đã nhận tiền" đúng số này: nối lại, không thu thêm
      linkable: waiting && manual.some((p) => p.orderId === r.orderId && p.amount === r.amount),
      at: r.createdAt.toISOString(),
    };
  });
}
export type CreditView = Awaited<ReturnType<typeof creditViews>>[number];

/**
 * Dữ liệu chuyển khoản cho màn thanh toán của một đơn. `autoPaid`: đơn vừa được máy tự ghi thu đủ khi tiền
 * về, màn đang mở đơn đó chuyển sang "Đã thu đủ" mà không cần tải lại trang.
 */
export async function orderTransfer(branchId: string, orderId: string) {
  const [autoPaid, target, rows] = await Promise.all([
    prisma.order.count({ where: { id: orderId, branchId, status: "COMPLETED" } }).then(
      async (closed) =>
        closed > 0 &&
        (await prisma.bankCredit.count({
          where: { branchId, orderId, status: "PAID", handledBy: null, handledAt: { not: null } },
        })) > 0,
    ),
    transferTarget(branchId),
    prisma.bankCredit.findMany({
      where: { branchId, orderId, status: { in: WAITING } },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
  ]);
  return { orderId, target, autoPaid, credits: await creditViews(branchId, rows) };
}
export type OrderTransfer = Awaited<ReturnType<typeof orderTransfer>>;

export async function desk(branchId: string, g: Record<string, string>) {
  const payment = g[P.PAYMENT] === "ALL",
    booking = payment || g[P.CUSTOMER] === "ALL";
  const recent = new Date(Date.now() - 600000);
  const [rows, credits, p, forms] = await Promise.all([
    g[P.ORDER] === "ALL" ? pendingRequests(branchId) : [],
    payment
      ? prisma.bankCredit
          .findMany({
            where: {
              branchId,
              OR: [
                { status: { in: WAITING } },
                { createdAt: { gte: recent } },
                { handledAt: { gte: recent } },
              ],
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          })
          .then((list) => creditViews(branchId, list))
      : [],
    payment
      ? prisma.guestPolicy.findUnique({ where: { branchId }, select: { voice: true } })
      : null,
    booking
      ? prisma.guestForm.findMany({
          where: { branchId, kind: "BOOK", status: "PENDING", expiresAt: { gt: new Date() } },
          orderBy: { expiresAt: "asc" },
          take: 50,
        })
      : [],
  ]);
  return {
    rows,
    credits,
    voice: !!p?.voice,
    bookings: forms.map((f) => ({ id: f.id, ...reservation.parse(f.payload) })),
  };
}
