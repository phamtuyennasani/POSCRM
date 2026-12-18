import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { channelSchema, listChannels, saveChannel } from "@/modules/price-lists/channels";

// Kênh bán (2.6.1)
export const GET = api({ permission: P.MENU }, async ({ actor }) => ({
  channels: await listChannels(actor.branchId),
}));

export const POST = api({ permission: P.MENU }, async ({ req, actor }) =>
  saveChannel(actor, null, await readJson(req, channelSchema)),
);
