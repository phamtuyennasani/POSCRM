import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { badRequest } from "@/lib/errors";
import { updateSettings } from "@/modules/settings/settings";
import { lanAddresses, serverAddressStatus } from "@/modules/system/alerts";

// Địa chỉ máy chủ cho các thiết bị (1B.7.3, 1B.7.4).
function port() {
  return Number(process.env.PORT ?? 3000);
}

export const GET = api({ permission: P.SYSTEM }, async ({ user }) => ({
  ...(await serverAddressStatus(user.branchId)),
  port: port(),
}));

export const PUT = api({ permission: P.SYSTEM }, async ({ req, user, actor }) => {
  const { address } = await readJson(req, z.object({ address: z.ipv4() }));
  if (!lanAddresses().includes(address))
    throw badRequest(`Máy chủ không có địa chỉ ${address} trong mạng của quán`);
  await updateSettings(actor, { "server.address": address });
  return { ...(await serverAddressStatus(user.branchId)), port: port() };
});
