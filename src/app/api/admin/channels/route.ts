import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { publish } from "@/modules/realtime/bus";
import { channelSchema, listChannels, saveChannel } from "@/modules/price-lists/channels";

// Kênh bán (2.6.1)
export const GET = api({ permission: P.MENU }, async ({ actor }) => ({
  channels: await listChannels(actor.branchId),
}));

// Thu ngân đang mở nhận ngay app mới thêm (nút Đơn từ app, 2.7.1)
export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const r = await saveChannel(actor, null, await readJson(req, channelSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return r;
});
