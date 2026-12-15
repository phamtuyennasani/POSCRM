import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { voidPayment, voidSchema } from "@/modules/payments/payments";
import { authorizeWithManager, versionField } from "@/server/orders-api";

const body = z.object({ ...versionField, ...voidSchema.shape });

// Hủy khoản đã thu khi đơn chưa xong: cần quyền hoàn tiền, thu ngân cần PIN quản lý (KE-HOACH 5.4).
export const DELETE = api<{ id: string; paymentId: string }>(
  { permission: P.PAYMENT },
  async ({ req, user, meta, actor, params }) => {
    const input = await readJson(req, body);
    const approvedBy = await authorizeWithManager({ req, user, meta }, P.REFUND);
    return voidPayment(
      actor,
      params.id,
      params.paymentId,
      input.version ?? null,
      input.reason,
      approvedBy,
    );
  },
);
