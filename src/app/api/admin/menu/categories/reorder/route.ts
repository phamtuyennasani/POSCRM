import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { reorderCategories } from "@/modules/menu/categories";

export const PUT = api({ permission: P.MENU }, async ({ req, actor }) => {
  const { ids } = await readJson(req, z.object({ ids: z.array(z.string().length(26)).max(500) }));
  await reorderCategories(actor, ids);
  return { ok: true };
});
