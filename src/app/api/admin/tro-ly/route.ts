import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { question, ask, changeSchedule, program } from "@/modules/extensions/assistant";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
export const POST = api({ permission: P.REPORT }, async ({ req, user }) =>
  ask(user, await readJson(req, question)),
);
export const PUT = api({ permission: P.REPORT }, async ({ req, user, actor }) =>
  changeSchedule(actor, user, await readJson(req, program), idempotencyKeyFrom(req)),
);
