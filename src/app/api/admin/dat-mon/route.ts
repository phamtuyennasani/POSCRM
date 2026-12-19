import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { shopSchema, saveShop } from "@/modules/extensions/shop";
export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) =>
  saveShop(actor, await readJson(req, shopSchema), idempotencyKeyFrom(req)),
);
