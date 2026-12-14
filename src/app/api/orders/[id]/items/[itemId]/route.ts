import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { z } from "zod";
import { removeDraftItem, updateItem } from "@/modules/orders/orders";
import { versionField, versionFromUrl } from "@/server/orders-api";

type Params = { id: string; itemId: string };
// Phần còn lại được kiểm tra trong updateItem
const body = z.object(versionField).passthrough();

// Sửa dòng nháp: số lượng, ghi chú, ưu tiên, mang về
export const PATCH = api<Params>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const { version, ...input } = await readJson(req, body);
  return updateItem(actor, params.id, version ?? null, params.itemId, input as never);
});

// Xóa dòng chưa gửi bếp (?version=...)
export const DELETE = api<Params>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  return removeDraftItem(actor, params.id, versionFromUrl(req), params.itemId);
});
