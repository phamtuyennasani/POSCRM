import { api, xlsxResponse } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { exportTables } from "@/modules/tables/tables";

export const GET = api({ permission: P.MENU }, async ({ user }) =>
  xlsxResponse(await exportTables(user.branchId), "ban.xlsx"),
);
