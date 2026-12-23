import { api, xlsxResponse } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { exportMenu, exportMenus } from "@/modules/menu/excel";

// Xuất thực đơn ra Excel (1A.1.13); file này cũng là file mẫu để nhập. Trang Món đang xem tất cả chi nhánh thì
// xuất gộp, có thêm cột Chi nhánh.
export const GET = api({ permission: P.MENU, total: true }, async ({ user, branches }) =>
  xlsxResponse(
    branches.length > 1
      ? await exportMenus(branches.map((b) => ({ id: b.branchId, name: b.branchName })))
      : await exportMenu(user.branchId),
    "thuc-don.xlsx",
  ),
);
