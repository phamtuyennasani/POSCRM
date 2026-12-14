import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listTemplates } from "@/modules/printing/template-service";

// Mẫu in (1A.3.5): tùy chọn hiện tại của từng loại phiếu.
export const GET = api({ permission: P.MENU }, async ({ user }) => ({
  templates: await listTemplates(user.branchId),
}));
