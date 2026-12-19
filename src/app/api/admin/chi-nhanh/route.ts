import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { manageBranch, branchAction } from "@/modules/extensions/branches";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
export const POST = api({ permission: P.SYSTEM }, async ({ actor, req }) =>
  manageBranch(actor, await readJson(req, branchAction), idempotencyKeyFrom(req)),
);
