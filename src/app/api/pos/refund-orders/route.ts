import { api } from "@/server/api";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { shiftStatus } from "@/modules/shifts/shifts";
import { z } from "zod";

// Chỉ liệt kê ca đang mở. Với hóa đơn cũ cần đúng mã in trên phiếu.
export const GET = api({ shiftLead: true, anyOf: [P.REFUND] }, async ({ user, req }) => {
  const { branchId } = user;
  const shift = await shiftStatus(branchId);
  if (!shift) return { orders: [] };
  const code = z
    .string()
    .trim()
    .max(80)
    .parse(new URL(req.url).searchParams.get("code") ?? "");
  const orders = await prisma.order.findMany({
    where: { branchId, status: "COMPLETED", ...(code ? { code } : { shiftId: shift.id }) },
    select: {
      id: true,
      code: true,
      total: true,
      completedAt: true,
      refunds: { select: { amount: true } },
      tables: { select: { table: { select: { name: true } } } },
    },
    orderBy: { completedAt: "desc" },
  });
  return {
    orders: orders.map(({ refunds, tables, ...order }) => ({
      ...order,
      table: tables.map((t) => t.table.name).join(", "),
      refunded: refunds.reduce((sum, r) => sum + r.amount, 0),
    })),
  };
});
