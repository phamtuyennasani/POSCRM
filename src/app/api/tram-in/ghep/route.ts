import { publicApi, readJson } from "@/server/api";
import { clientIp } from "@/modules/access/zone";
import { pairAgent, pairSchema } from "@/modules/printing/agents";

// Trạm in gửi mã ghép một lần và nhận khóa riêng (8B.2).
export const POST = publicApi(async ({ req }) =>
  pairAgent(
    await readJson(req, pairSchema),
    clientIp((name) => req.headers.get(name)),
  ),
);
