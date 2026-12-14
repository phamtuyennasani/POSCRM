import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { categoryInputSchema, updateCategory } from "@/modules/menu/categories";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  await updateCategory(actor, params.id, await readJson(req, categoryInputSchema));
  return { ok: true };
});
