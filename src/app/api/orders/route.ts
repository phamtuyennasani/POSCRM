import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { openOrder, openOrderSchema } from "@/modules/orders/orders";
import { getFloor } from "@/modules/orders/queries";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

// Danh sách đơn đang mở (thẻ đơn ở thanh trên, 1A.5.2)
export const GET = api({ permission: P.ORDER }, async ({ actor }) => {
  const floor = await getFloor(actor.branchId);
  return { orders: floor.orders };
});

// Mở đơn (1A.4.2); gửi kèm tiêu đề Idempotency-Key để bấm hai lần không mở hai đơn
export const POST = api({ permission: P.ORDER }, async ({ req, actor }) => {
  return openOrder(actor, await readJson(req, openOrderSchema), idempotencyKeyFrom(req));
});
