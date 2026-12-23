import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { orderTransfer } from "@/modules/guest/desk";
import { holdOrder } from "@/modules/payments/hold";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";

// Màn thanh toán của một đơn: tài khoản và nội dung cho mã QR, các khoản tiền về đang chờ ghi thu (5.6.8)
export const GET = api<{ id: string }>({ permission: P.PAYMENT }, async ({ actor, params }) =>
  orderTransfer(actor.branchId, params.id),
);

// { hold: true }: thu ngân đang nhập hóa đơn công ty, tiền về thì chờ người bấm thay vì tự đóng đơn
export const POST = api<{ id: string }>(
  { permission: P.PAYMENT },
  async ({ req, actor, params }) => {
    const { hold } = await readJson(req, z.object({ hold: z.boolean() }));
    const where = { id: params.id, branchId: actor.branchId };
    if (!(await prisma.order.count({ where }))) throw notFound("Không tìm thấy đơn");
    holdOrder(params.id, hold);
    return { ok: true };
  },
);
