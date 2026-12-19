import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { operate, serviceAction } from "@/modules/extensions/service";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
export const POST = api({ anyOf: [P.ORDER, P.PAYMENT] }, async ({ req, actor, user }) =>
  operate(actor, await readJson(req, serviceAction), idempotencyKeyFrom(req), user.grants),
);
