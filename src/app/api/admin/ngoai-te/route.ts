import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { currencyInput, saveCurrency } from "@/modules/extensions/exchange";
export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) =>
  saveCurrency(actor, await readJson(req, currencyInput), idempotencyKeyFrom(req)),
);
