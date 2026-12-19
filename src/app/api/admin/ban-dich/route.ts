import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { translationSchema, saveTranslation } from "@/modules/extensions/translations";
export const POST = api({ permission: P.MENU }, async ({ req, actor }) =>
  saveTranslation(actor, await readJson(req, translationSchema), idempotencyKeyFrom(req)),
);
