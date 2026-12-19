import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { pendingRequests } from "@/modules/guest/requests";
import { reservation } from "@/modules/guest/forms";
export async function desk(branchId: string, g: Record<string, string>) {
  const payment = g[P.PAYMENT] === "ALL",
    booking = payment || g[P.CUSTOMER] === "ALL";
  const [rows, credits, p, forms] = await Promise.all([
    g[P.ORDER] === "ALL" ? pendingRequests(branchId) : [],
    payment
      ? prisma.bankCredit.findMany({
          where: {
            branchId,
            OR: [{ paymentId: null }, { createdAt: { gte: new Date(Date.now() - 600000) } }],
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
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
    credits: credits.map((r) => ({
      id: r.id,
      memo: r.memo,
      amount: r.amount,
      status: r.status,
      orderId: r.orderId,
      at: r.createdAt.toISOString(),
    })),
    voice: !!p?.voice,
    bookings: forms.map((f) => ({ id: f.id, ...reservation.parse(f.payload) })),
  };
}
