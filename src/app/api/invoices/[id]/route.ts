import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { getInvoice } from "@/modules/reports/invoices";

// Chi tiết hóa đơn (1B.5.1): món, các bước tính tiền, khoản thu, ca, lý do hủy.
export const GET = api<{ id: string }>({}, async ({ user, params }) => {
  const scope = user.grants[P.REPORT];
  if (!scope) throw forbidden("Bạn không có quyền xem hóa đơn");
  return getInvoice(user.branchId, params.id, scope === "OWN" ? user.userId : undefined);
});
