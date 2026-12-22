import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { updateUser, userInputSchema } from "@/modules/users/users";

export const PUT = api<{ id: string }>(
  { permission: P.SYSTEM },
  async ({ req, user, actor, params }) => {
    const input = await readJson(req, userInputSchema);
    await updateUser(actor, params.id, input, user.sessionId);
    return { ok: true };
  },
);
