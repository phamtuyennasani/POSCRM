import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listAreasAndTables } from "@/modules/tables/tables";

export const GET = api({ anyOf: [P.MENU, P.ORDER] }, async ({ user }) =>
  listAreasAndTables(user.branchId),
);
