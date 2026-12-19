import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { incoming, decision, resolveOnline } from "@/modules/extensions/shop";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
export const GET = api({ permission: P.ORDER }, async ({ actor }) => incoming(actor.branchId));
export const POST = api({ permission: P.ORDER }, async ({ actor, req }) =>
  resolveOnline(actor, await readJson(req, decision), idempotencyKeyFrom(req)),
);
