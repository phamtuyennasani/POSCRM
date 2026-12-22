import { prisma } from "@/lib/db";
import { seedBase } from "../../prisma/seed";
import { login } from "@/modules/auth/login";
import { SESSION_COOKIE, isAppToken } from "@/modules/auth/session";
import { ensurePaymentMethods } from "@/modules/payments/methods";

let seeded: Awaited<ReturnType<typeof seedBase>> | null = null;

export async function ensureSeed() {
  if (!seeded) {
    seeded = await seedBase(prisma as never);
    // Mặc định quán in hóa đơn bằng trình duyệt. Các bài soi lệnh gửi máy in thì cần in ra máy in mạng;
    // bài in-trinh-duyet tự đổi lại.
    const at = { branchId: seeded.branch.id, key: "receipt.printVia" };
    await prisma.setting.upsert({
      where: { branchId_key: at },
      create: { ...at, value: "printer" },
      update: { value: "printer" },
    });
  }
  return seeded;
}

export async function userId(username: string) {
  return (await prisma.user.findUniqueOrThrow({ where: { username } })).id;
}

/** Đăng nhập và trả về mã phiên. */
export async function loginAs(username: string, secret: string, client: "app" | "web" = "web") {
  const r = await login({ userId: await userId(username), secret, client });
  return r.token;
}

export function request(
  url: string,
  init: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(init.headers ?? {}),
  };
  if (init.token && isAppToken(init.token)) headers.authorization = `Bearer ${init.token}`;
  else if (init.token) headers.cookie = `${SESSION_COOKIE}=${init.token}`;
  return new Request(`http://localhost${url}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers,
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
}

export const noParams = { params: Promise.resolve({}) };

export function params<P>(p: P) {
  return { params: Promise.resolve(p) };
}

export async function resetUser(username: string) {
  await prisma.user.update({ where: { username }, data: { failedAttempts: 0, lockedUntil: null } });
}

/** Thu tiền cần ca đang mở (1B.4.2): mở một ca nếu quán chưa có ca nào đang mở. */
export async function ensureOpenShift(actor: import("@/modules/audit/audit").AuditActor) {
  const open = await prisma.shift.findFirst({ where: { branchId: actor.branchId, openSlot: 1 } });
  if (open) return open.id;
  const { openShift } = await import("@/modules/shifts/shifts");
  return (await openShift(actor, { openingCash: 1_000_000 })).shift.id;
}

/**
 * Đơn mang về đã thu đủ dựng thẳng vào cơ sở dữ liệu, kèm bản ghi hóa đơn điện tử "chờ gửi"
 * (không tạo việc trong hàng đợi). Dùng cho bài hóa đơn điện tử cần chủ động giờ bán.
 */
export async function paidOrderWithEInvoice(
  branchId: string,
  code: string,
  opts: { completedAt?: Date; buyerTaxCode?: string; buyerCompany?: string } = {},
) {
  const at = opts.completedAt ?? new Date();
  const cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!;
  const order = await prisma.order.create({
    data: {
      branchId,
      code,
      type: "TAKEAWAY",
      status: "COMPLETED",
      paymentStatus: "PAID",
      businessDay: at.toISOString().slice(0, 10),
      openedAt: at,
      completedAt: at,
      itemsTotal: 360_000,
      taxTotal: 26_667, // Giá đã gồm thuế 8%.
      total: 360_000,
      paidTotal: 360_000,
    },
  });
  await prisma.payment.create({
    data: {
      branchId,
      orderId: order.id,
      methodId: cash.id,
      kind: cash.kind,
      methodName: cash.name,
      amount: order.total,
      businessDay: order.businessDay,
      createdAt: at,
    },
  });
  await prisma.orderItem.create({
    data: {
      orderId: order.id,
      name: "Lẩu thái",
      unit: "nồi",
      unitPrice: 180_000,
      quantity: 2,
      amount: 360_000,
      taxRateBp: 800,
      status: "SERVED",
    },
  });
  return prisma.eInvoice.create({
    data: {
      branchId,
      orderId: order.id,
      buyerTaxCode: opts.buyerTaxCode ?? null,
      buyerCompany: opts.buyerCompany ?? (opts.buyerTaxCode ? "Công ty thử" : null),
    },
  });
}
