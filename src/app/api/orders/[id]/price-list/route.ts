import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import {
  choiceNeedsApproval,
  orderPriceListSchema,
  setOrderPriceList,
} from "@/modules/price-lists/change";
import { authorizeWithManager, versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Đổi bảng giá cho đơn (2.6.4): { choice: "auto" | "listed" | mã bảng giá, reprice }. Chọn giữa các bảng
// đang cùng khớp thì làm ngay; chọn khác là đổi giá, cần quyền sửa giá hoặc PIN quản lý.
export const POST = api<{ id: string }>({ permission: P.ORDER }, async (args) => {
  const { version, ...raw } = await readJson(args.req, body);
  const input = orderPriceListSchema.parse(raw);
  const approval = (await choiceNeedsApproval(args.actor.branchId, args.params.id, input))
    ? { by: await authorizeWithManager(args, P.PRICE_EDIT) }
    : null;
  return setOrderPriceList(args.actor, args.params.id, version ?? null, input, approval);
});
