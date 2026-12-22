import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { agentName, createAgent, listAgents } from "@/modules/printing/agents";

export const GET = api({ permission: P.MENU }, async ({ user }) => listAgents(user.branchId));

export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) =>
  createAgent(actor, (await readJson(req, z.object({ name: agentName }))).name),
);
