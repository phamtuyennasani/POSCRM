import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { decideHeld } from "@/modules/printing/delivery";

export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  await decideHeld(actor, params.id, (await readJson(req, z.object({ print: z.boolean() }))).print);
});
