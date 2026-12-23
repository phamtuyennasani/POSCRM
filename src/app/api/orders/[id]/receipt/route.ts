import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { reprintReceipt } from "@/modules/payments/payments";

// In lại hóa đơn của đơn đã thu (1B.3.13): ghi "IN LẠI" và ghi nhật ký.
// { first: true }: màn thanh toán xin bản đầu tiên sau khi tiền về tự ghi thu (5.6.8), máy chủ tự kiểm tra.
export const POST = api<{ id: string }>(
  { permission: P.PAYMENT },
  async ({ req, actor, params }) => {
    const body = (await req.json().catch(() => null)) as { first?: unknown } | null;
    return reprintReceipt(actor, params.id, body?.first === true);
  },
);
