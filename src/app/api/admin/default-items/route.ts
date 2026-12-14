import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { defaultItemsSchema, listDefaultItems, saveDefaultItems } from "@/modules/orders/config";

// Món tự thêm khi mở đơn (1A.4.8)
export const GET = api({ permission: P.MENU }, async ({ actor }) => ({
  items: await listDefaultItems(actor.branchId),
}));

export const PUT = api({ permission: P.MENU }, async ({ req, actor }) => {
  const input = await readJson(req, z.object({ items: defaultItemsSchema }));
  return saveDefaultItems(actor, input.items);
});
