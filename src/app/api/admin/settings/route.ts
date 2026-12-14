import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { getSettings, updateSettings } from "@/modules/settings/settings";

export const GET = api({ permission: P.SYSTEM }, async ({ user }) => ({
  settings: await getSettings(user.branchId),
}));

export const PUT = api({ permission: P.SYSTEM }, async ({ req, actor }) => {
  const changes = await readJson(req, z.record(z.string(), z.unknown()));
  return { settings: await updateSettings(actor, changes) };
});
