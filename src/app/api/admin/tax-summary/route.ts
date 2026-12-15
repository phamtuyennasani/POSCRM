import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { taxSummary } from "@/modules/settings/tax-summary";

// Số món theo nhóm thuế suất và danh sách khu vực cho thẻ "Thuế, thu khác" (1B.2.7)
export const GET = api({ permission: P.SYSTEM }, async ({ actor }) => taxSummary(actor.branchId));
