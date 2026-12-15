import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { reprintReceipt } from "@/modules/payments/payments";

// In lại hóa đơn của đơn đã thu (1B.3.13): ghi "IN LẠI" và ghi nhật ký.
export const POST = api<{ id: string }>({ permission: P.PAYMENT }, async ({ actor, params }) =>
  reprintReceipt(actor, params.id),
);
