import { publicApi, readJson } from "@/server/api";
import { authAgent, devicesSchema, saveDevices } from "@/modules/printing/agents";

// Danh sách máy in trạm tìm thấy trong mạng quán và trong Windows (8B.7, 8B.9).
export const POST = publicApi(async ({ req }) => {
  const agent = await authAgent(req);
  await saveDevices(agent, (await readJson(req, devicesSchema)).devices);
});
