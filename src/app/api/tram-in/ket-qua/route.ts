import { publicApi, readJson } from "@/server/api";
import { authAgent } from "@/modules/printing/agents";
import { reportResults, resultsSchema } from "@/modules/printing/delivery";

// Trạm in báo phiếu đã in hoặc lỗi (8B.3, 8B.4). Gửi lại nhiều lần cũng chỉ tính một lần.
export const POST = publicApi(async ({ req }) => {
  const agent = await authAgent(req);
  await reportResults(agent, (await readJson(req, resultsSchema)).results);
});
