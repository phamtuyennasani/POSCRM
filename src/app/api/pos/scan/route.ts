import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { scan, scanInput } from "@/modules/extensions/labels";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
export const POST = api({ permission: P.ORDER }, async ({ req, actor }) =>
  scan(actor, await readJson(req, scanInput), idempotencyKeyFrom(req)),
);
