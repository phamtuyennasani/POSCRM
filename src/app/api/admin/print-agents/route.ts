import { z } from "zod";
import { api, readJson } from "@/server/api";
import { isAdmin, P } from "@/modules/auth/permissions";
import { memberships } from "@/modules/extensions/branches";
import { actorAt, agentName, createAgent, listAgents } from "@/modules/printing/agents";

export const GET = api({ permission: P.MENU }, async ({ user }) => {
  const owned = isAdmin(user.roleCode)
    ? (await memberships(user.userId)).filter((b) => b.owner)
    : [{ id: user.branchId, name: user.branchName }];
  return listAgents(
    user.branchId,
    owned.map(({ id, name }) => ({ id, name })),
  );
});

const newAgent = z.object({ name: agentName, branchId: z.string().length(26).optional() });

export const POST = api({ permission: P.SYSTEM }, async ({ req, actor }) => {
  const { name, branchId = actor.branchId } = await readJson(req, newAgent);
  return createAgent(await actorAt(actor, branchId), name);
});
