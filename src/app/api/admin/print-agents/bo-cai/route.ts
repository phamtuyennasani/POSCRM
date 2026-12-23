import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { installerResponse } from "@/modules/printing/agent-release";

// Tải bộ cài Trạm in từ trang Quản lý (8B.10).
export const GET = api({ permission: P.MENU }, async ({ req }) => installerResponse(req));
