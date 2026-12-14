import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { parseKind, resetTemplate } from "@/modules/printing/template-service";

export const POST = api<{ kind: string }>({ permission: P.MENU }, async ({ actor, params }) => ({
  options: await resetTemplate(actor, parseKind(params.kind)),
}));
