import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { detail, id, saveSetup, setupSchema } from "@/modules/crm/profiles";
import { overview, campaigns } from "@/modules/crm/reports";
import { campaignSchema, managePromo } from "@/modules/crm/promotions";
import { adjust, adjustSchema } from "@/modules/crm/accounts";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { badRequest } from "@/lib/errors";
export const GET = api({ permission: P.CUSTOMER }, async ({ req, actor }) => {
  const q = new URL(req.url).searchParams;
  if (q.has("customer")) return detail(actor.branchId, id.parse(q.get("customer")));
  if (q.has("programs")) return campaigns(actor.branchId);
  return overview(actor.branchId);
});
export const POST = api({ permission: P.CUSTOMER }, async ({ req, actor }) => {
  const op = new URL(req.url).searchParams.get("op");
  if (op === "adjust") {
    const key = idempotencyKeyFrom(req);
    if (!key) throw badRequest("Thiếu mã giao dịch");
    return adjust(actor, await readJson(req, adjustSchema), key);
  }
  if (op === "program") return managePromo(actor, await readJson(req, campaignSchema));
  return saveSetup(actor, await readJson(req, setupSchema));
});
