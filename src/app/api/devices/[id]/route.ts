import { z } from "zod";
import { api, readJson } from "@/server/api";
import { decideLoginDevice } from "@/modules/auth/devices";

export const POST = api<{ id: string }>({}, async ({ req, user, actor, params }) => {
  const { approve } = await readJson(req, z.object({ approve: z.boolean() }).strict());
  return decideLoginDevice(user, actor, params.id, approve);
});
