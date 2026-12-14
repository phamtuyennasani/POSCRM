import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { parseKind, saveTemplate } from "@/modules/printing/template-service";

export const PUT = api<{ kind: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  const { options } = await readJson(req, z.object({ options: z.record(z.string(), z.unknown()) }));
  return { options: await saveTemplate(actor, parseKind(params.kind), options) };
});
