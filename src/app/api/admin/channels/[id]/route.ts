import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { channelSchema, deleteChannel, saveChannel } from "@/modules/price-lists/channels";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) =>
  saveChannel(actor, params.id, await readJson(req, channelSchema)),
);

export const DELETE = api<{ id: string }>({ permission: P.MENU }, async ({ actor, params }) =>
  deleteChannel(actor, params.id),
);
