import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { unlockUser } from "@/modules/users/users";

export const POST = api<{ id: string }>({ permission: P.SYSTEM }, async ({ actor, params }) => {
  await unlockUser(actor, params.id);
  return { ok: true };
});
