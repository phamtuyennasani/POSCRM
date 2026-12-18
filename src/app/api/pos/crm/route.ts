import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { accountInfo, cashMovement, cashSchema } from "@/modules/crm/accounts";
import { id } from "@/modules/crm/profiles";
import { choiceSchema } from "@/modules/crm/discounts";
import { chooseBenefits } from "@/modules/orders/orders";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { badRequest } from "@/lib/errors";
import { z } from "zod";
export const GET = api({ permission: P.PAYMENT }, async ({ req, actor }) =>
  accountInfo(actor.branchId, id.parse(new URL(req.url).searchParams.get("id"))),
);
export const POST = api({ permission: P.PAYMENT }, async ({ req, actor }) => {
  if (new URL(req.url).searchParams.has("promo")) {
    const { orderId, version, choice, addGift } = await readJson(
      req,
      z.object({
        orderId: id,
        version: z.number().int(),
        choice: choiceSchema,
        addGift: id.optional(),
      }),
    );
    return chooseBenefits(actor, orderId, version, choice, addGift);
  }
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã giao dịch");
  return cashMovement(actor, await readJson(req, cashSchema), key);
});
