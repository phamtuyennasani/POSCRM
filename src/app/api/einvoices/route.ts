import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { listEInvoicesIn } from "@/modules/einvoice/admin";

// Danh sách hóa đơn điện tử (2.1.7): người xem được báo cáo cả quán. Trang Quản lý đang xem tất cả chi nhánh thì
// gộp hóa đơn và số đếm của mọi nơi người đó xem được.
export const GET = api({ permission: P.REPORT, total: true }, async ({ req, branches }) => {
  const full = branches.filter((b) => b.grants[P.REPORT] === "ALL");
  if (!full.length) throw forbidden();
  const sp = new URL(req.url).searchParams;
  return listEInvoicesIn(
    full.map((b) => b.branchId),
    { status: sp.get("status") ?? undefined, q: sp.get("q") ?? undefined },
  );
});
