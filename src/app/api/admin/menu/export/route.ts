import { api, xlsxResponse } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { exportMenu } from "@/modules/menu/excel";

// Xuất thực đơn ra Excel (1A.1.13); file này cũng là file mẫu để nhập.
export const GET = api({ permission: P.MENU }, async ({ user }) =>
  xlsxResponse(await exportMenu(user.branchId), "thuc-don.xlsx"),
);
