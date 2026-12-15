import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { discountSchema, setOrderDiscount } from "@/modules/orders/discounts";
import { authorizeDiscount, versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Giảm giá cả đơn (1B.2.3): { type, value, reason }; value 0 là bỏ giảm giá.
// Quá hạn mức của thu ngân thì cần PIN quản lý (tiêu đề X-Approval); người duyệt lưu cùng đơn.
export const POST = api<{ id: string }>(
  { permission: P.ORDER },
  async ({ req, user, meta, actor, params }) => {
    const { version, ...raw } = await readJson(req, body);
    const input = discountSchema.parse(raw);
    const approvedBy = await authorizeDiscount({ req, user, meta }, "order", input);
    return setOrderDiscount(actor, params.id, version ?? null, input, approvedBy);
  },
);
