import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { installerResponse } from "@/modules/printing/agent-release";

// Tải bộ cài Trạm in từ trang Quản lý (8B.10). Bộ cài dùng chung cho mọi chi nhánh nên đang xem gộp vẫn tải được.
export const GET = api({ permission: P.MENU, total: true }, async ({ req }) =>
  installerResponse(req),
);
