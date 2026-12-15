import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { getEInvoice } from "@/modules/einvoice/admin";

export const GET = api<{ id: string }>({ permission: P.REPORT }, async ({ user, params }) => {
  if (user.grants[P.REPORT] !== "ALL") throw forbidden();
  return getEInvoice(user.branchId, params.id);
});
