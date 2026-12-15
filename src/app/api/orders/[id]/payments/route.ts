import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { collectPayment } from "@/modules/payments/payments";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Thu một khoản (1B.3.4): { methodId, amount, received?, thẻ: cardType, approvalCode, cardLast4, terminal }.
// Thu đủ thì đơn tự hoàn tất, in hóa đơn, mở két (1B.3.11, 1B.3.13). Có mã chống trùng (1B.3.10).
export const POST = api<{ id: string }>(
  { permission: P.PAYMENT },
  async ({ req, actor, params }) => {
    const { version, ...input } = await readJson(req, body);
    return collectPayment(
      actor,
      params.id,
      version ?? null,
      input as never,
      idempotencyKeyFrom(req),
    );
  },
);
