import { publicApi, readJson } from "@/server/api";
import { pollForAgent, pollSchema } from "@/modules/printing/agent-poll";

export const dynamic = "force-dynamic";

// Trạm in hỏi phiếu, giữ kết nối tới 20 giây khi chưa có gì để in (8B.3).
export const POST = publicApi(async ({ req }) =>
  pollForAgent(req, await readJson(req, pollSchema)),
);
