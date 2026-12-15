import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { discountSchema, setItemDiscount } from "@/modules/orders/discounts";
import { authorizeDiscount, versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Giảm giá từng món (1B.2.2): { type: "PERCENT" | "AMOUNT", value, reason }; value 0 là bỏ giảm giá.
// Quá hạn mức của thu ngân thì cần PIN quản lý (tiêu đề X-Approval).
export const POST = api<{ id: string; itemId: string }>(
  { permission: P.ORDER },
  async ({ req, user, meta, actor, params }) => {
    const { version, ...raw } = await readJson(req, body);
    const input = discountSchema.parse(raw);
    const approvedBy = await authorizeDiscount({ req, user, meta }, "item", input);
    return setItemDiscount(actor, params.id, version ?? null, params.itemId, input, approvedBy);
  },
);
