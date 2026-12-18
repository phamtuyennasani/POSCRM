import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { appOrderSchema } from "@/modules/app-orders/shared";
import { updateAppOrder } from "@/modules/app-orders/update";
import { versionField } from "@/server/orders-api";

// Sửa app, mã đơn app khi nhập nhầm (2.7.1): { channelId, appOrderCode }; chỉ khi chưa thu tiền.
export const PUT = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const { version, ...input } = await readJson(req, appOrderSchema.extend(versionField));
  return updateAppOrder(actor, params.id, version ?? null, input);
});
