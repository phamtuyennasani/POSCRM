import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { methodUpdateSchema, updatePaymentMethod } from "@/modules/payments/methods";

// Sửa tên, bật tắt, tài khoản nhận chuyển khoản, danh sách máy POS
export const PUT = api<{ id: string }>({ permission: P.SYSTEM }, async ({ req, actor, params }) => {
  await updatePaymentMethod(actor, params.id, await readJson(req, methodUpdateSchema));
  return { ok: true };
});
