import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { listEInvoices } from "@/modules/einvoice/admin";

// Danh sách hóa đơn điện tử (2.1.7): người xem được báo cáo cả quán.
export const GET = api({ permission: P.REPORT }, async ({ req, user }) => {
  if (user.grants[P.REPORT] !== "ALL") throw forbidden();
  const sp = new URL(req.url).searchParams;
  return listEInvoices(user.branchId, {
    status: sp.get("status") ?? undefined,
    q: sp.get("q") ?? undefined,
  });
});
