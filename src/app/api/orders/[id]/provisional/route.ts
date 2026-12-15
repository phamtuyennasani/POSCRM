import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { printProvisional } from "@/modules/payments/payments";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionOnly } from "@/server/orders-api";

// In tạm tính (1B.3.2): tự gửi bếp món chưa gửi, đếm số lần in, kèm mã VietQR đúng số tiền.
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const input = await readJson(req, versionOnly);
  return printProvisional(actor, params.id, input.version ?? null, idempotencyKeyFrom(req));
});
