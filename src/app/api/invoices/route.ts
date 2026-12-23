import { api, xlsxResponse } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { exported } from "@/modules/audit/query";
import { listInvoicesIn } from "@/modules/reports/invoices";
import { invoicesWorkbook } from "@/modules/reports/excel";

// Danh sách hóa đơn (1B.5.1): lọc theo ngày, ca, bàn, nhân viên, hình thức; xuất Excel. Trang Quản lý đang xem
// tất cả chi nhánh thì danh sách, số tổng và file Excel gộp mọi nơi (quyết định 146).
// Người chỉ xem "ca của mình" chỉ thấy hóa đơn thu đủ trong ca mình mở hoặc kết.
export const GET = api({ total: true }, async ({ req, branches, actor }) => {
  const scopes = branches.flatMap((b) => {
    const scope = b.grants[P.REPORT];
    return scope
      ? [{ branchId: b.branchId, onlyUser: scope === "OWN" ? b.userId : undefined }]
      : [];
  });
  if (!scopes.length) throw forbidden("Bạn không có quyền xem hóa đơn");
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const exportXlsx = sp.export === "xlsx";
  const result = await listInvoicesIn(scopes, sp, { all: exportXlsx });
  if (!exportXlsx) return result;
  await exported(actor, scopes, "orders", (branchId) => {
    const count = result.rows.filter((r) => r.branchId === branchId).length;
    return `Danh sách hóa đơn (${count} dòng)`;
  });
  const name =
    sp.from && sp.to && sp.from !== sp.to ? `${sp.from}_${sp.to}` : (sp.from ?? sp.to ?? "hom-nay");
  const names = new Map(branches.map((b) => [b.branchId, b.branchName]));
  return xlsxResponse(
    await invoicesWorkbook(
      result.rows,
      scopes.length > 1 ? (id) => names.get(id) ?? "" : undefined,
    ),
    `hoa-don-${name}.xlsx`,
  );
});
