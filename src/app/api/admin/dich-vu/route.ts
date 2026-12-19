import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { serviceInput, setService } from "@/modules/extensions/service";
export const POST = api({ permission: P.MENU }, async ({ req, actor }) =>
  setService(actor, await readJson(req, serviceInput), idempotencyKeyFrom(req)),
);
