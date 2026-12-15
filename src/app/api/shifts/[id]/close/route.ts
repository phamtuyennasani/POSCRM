import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { closeShift } from "@/modules/shifts/shifts";
import { closeShiftSchema } from "@/modules/shifts/shared";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

// Kết ca (1B.4.4): tiền đếm được, lý do chênh lệch, đối chiếu thẻ theo máy POS; in phiếu bàn giao.
export const POST = api<{ id: string }>({ permission: P.PAYMENT }, async ({ req, actor, params }) =>
  closeShift(actor, params.id, await readJson(req, closeShiftSchema), idempotencyKeyFrom(req)),
);
