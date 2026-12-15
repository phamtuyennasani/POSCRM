import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { deleteSurcharge, saveSurcharge, surchargeSchema } from "@/modules/orders/surcharges";

export const PUT = api<{ id: string }>({ permission: P.SYSTEM }, async ({ req, actor, params }) => {
  return saveSurcharge(actor, params.id, await readJson(req, surchargeSchema));
});

export const DELETE = api<{ id: string }>({ permission: P.SYSTEM }, async ({ actor, params }) => {
  return deleteSurcharge(actor, params.id);
});
