import { publicApi } from "@/server/api";
import { authAgent } from "@/modules/printing/agents";
import { installerResponse } from "@/modules/printing/agent-release";

// Trạm in tải bản mới để tự cập nhật (8B.10); chữ ký do trạm tự kiểm tra.
export const GET = publicApi(async ({ req }) => {
  await authAgent(req);
  return installerResponse(req);
});
