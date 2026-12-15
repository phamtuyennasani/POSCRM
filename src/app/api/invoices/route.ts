import { api, xlsxResponse } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { writeAudit } from "@/modules/audit/audit";
import { listInvoices } from "@/modules/reports/invoices";
import { invoicesWorkbook } from "@/modules/reports/excel";

// Danh sách hóa đơn (1B.5.1): lọc theo ngày, ca, bàn, nhân viên, hình thức; xuất Excel.
// Người chỉ xem "ca của mình" chỉ thấy hóa đơn thu đủ trong ca mình mở hoặc kết.
export const GET = api({}, async ({ req, user, actor }) => {
  const scope = user.grants[P.REPORT];
  if (!scope) throw forbidden("Bạn không có quyền xem hóa đơn");
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const exportXlsx = sp.export === "xlsx";
  const result = await listInvoices(user.branchId, sp, {
    onlyUser: scope === "OWN" ? user.userId : undefined,
    all: exportXlsx,
  });
  if (!exportXlsx) return result;
  await writeAudit(prisma, actor, {
    action: "data.export",
    entityType: "orders",
    entityLabel: `Danh sách hóa đơn (${result.rows.length} dòng)`,
  });
  const name =
    sp.from && sp.to && sp.from !== sp.to ? `${sp.from}_${sp.to}` : (sp.from ?? sp.to ?? "hom-nay");
  return xlsxResponse(await invoicesWorkbook(result.rows), `hoa-don-${name}.xlsx`);
});
