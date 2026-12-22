import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import {
  agentName,
  removeAgent,
  renameAgent,
  renewAgentCode,
  requestScan,
} from "@/modules/printing/agents";

type Id = { id: string };

export const PUT = api<Id>({ permission: P.SYSTEM }, async ({ req, actor, params }) => {
  await renameAgent(actor, params.id, (await readJson(req, z.object({ name: agentName }))).name);
});

export const DELETE = api<Id>({ permission: P.SYSTEM }, async ({ actor, params }) => {
  await removeAgent(actor, params.id);
});

// Lấy mã ghép mới để đổi máy tính, hoặc bảo trạm tìm lại máy in.
export const POST = api<Id>({ permission: P.SYSTEM }, async ({ req, actor, params }) => {
  const { action } = await readJson(req, z.object({ action: z.enum(["code", "scan"]) }));
  if (action === "code") return renewAgentCode(actor, params.id);
  await requestScan(actor, params.id);
});
