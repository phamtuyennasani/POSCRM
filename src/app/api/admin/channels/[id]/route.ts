import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { publish } from "@/modules/realtime/bus";
import { channelSchema, deleteChannel, saveChannel } from "@/modules/price-lists/channels";

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  const r = await saveChannel(actor, params.id, await readJson(req, channelSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});

export const DELETE = api<{ id: string }>({ permission: P.MENU }, async ({ actor, params }) => {
  const r = await deleteChannel(actor, params.id);
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});
