import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { formatInput, setFormat } from "@/modules/extensions/labels";
export const POST = api({ permission: P.MENU }, async ({ req, actor }) =>
  setFormat(actor, await readJson(req, formatInput), idempotencyKeyFrom(req)),
);
