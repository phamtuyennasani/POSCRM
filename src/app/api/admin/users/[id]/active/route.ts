import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setUserActive } from "@/modules/users/users";

export const POST = api<{ id: string }>(
  { permission: P.SYSTEM },
  async ({ req, actor, params }) => {
    const { active } = await readJson(req, z.object({ active: z.boolean() }));
    await setUserActive(actor, params.id, active);
    return { ok: true };
  },
);
