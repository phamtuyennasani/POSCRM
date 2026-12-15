import "server-only";
import { z } from "zod";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { discountNeedsApproval } from "@/modules/orders/discounts";
import { getSettings } from "@/modules/settings/settings";
import { approvalFromHeaders } from "./api";
import type { SessionUser } from "@/modules/auth/session";
import { authorize, type RequestMeta } from "./auth";

// Dùng chung cho các API đơn hàng: số phiên bản máy đang xem (1A.4.11).
export const versionField = { version: z.number().int().positive().nullable().optional() };
export const versionOnly = z.object(versionField);
export const versionFromUrl = (req: Request) => {
  const v = new URL(req.url).searchParams.get("version");
  return v ? Number(v) : null;
};

/**
 * Giảm giá (1B.2.2, 1B.2.3, KE-HOACH 5.6): người có quyền đầy đủ làm ngay; người "cần PIN quản lý"
 * làm ngay khi trong hạn mức cài đặt, quá hạn mức thì cần PIN (tiêu đề X-Approval).
 */
export async function authorizeDiscount(
  args: { req: Request; user: SessionUser; meta: RequestMeta },
  kind: "item" | "order",
  input: { type: "PERCENT" | "AMOUNT"; value: number },
) {
  const scope = args.user.grants[P.VOID_DISCOUNT];
  if (!scope) throw forbidden("Bạn không có quyền giảm giá");
  if (scope !== "APPROVAL") return null;
  const settings = await getSettings(args.user.branchId);
  if (!discountNeedsApproval(kind, input, settings)) return null;
  const r = await authorize(args.user, P.VOID_DISCOUNT, approvalFromHeaders(args.req), args.meta);
  return r.approvedBy;
}
