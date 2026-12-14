import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { reorder } from "@/modules/tables/tables";

export const PUT = api({ permission: P.MENU }, async ({ req, actor }) => {
  const { kind, ids } = await readJson(
    req,
    z.object({ kind: z.enum(["area", "table"]), ids: z.array(z.string().length(26)).max(500) }),
  );
  await reorder(actor, kind, ids);
  return { ok: true };
});
