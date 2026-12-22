import "server-only";
import { z } from "zod";
import { AppError, forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { discountNeedsApproval } from "@/modules/orders/discounts";
import type { Approved } from "@/modules/orders/orders";
import { getSettings } from "@/modules/settings/settings";
import { approvalFromHeaders } from "./api";
import type { SessionUser } from "@/modules/auth/session";
import { authorize, verifyApprover, type RequestMeta } from "./auth";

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

/**
 * Việc có khi mới cần quyền hủy món (kiểm đồ món qua bếp, cân lại nhẹ hơn): xem người làm tự có quyền hoặc
 * có gửi kèm PIN quản lý không. Có cần hay không thì lệnh nghiệp vụ quyết, sau khi đọc dòng món.
 */
export async function voidApproval(args: {
  req: Request;
  user: SessionUser;
  meta: RequestMeta;
}): Promise<Approved> {
  if (args.user.grants[P.VOID_DISCOUNT] === "ALL") return { allowed: true, by: null };
  const pin = approvalFromHeaders(args.req);
  if (!pin) return { allowed: false, by: null };
  const by = await verifyApprover(args.user.branchId, P.VOID_DISCOUNT, pin, args.meta);
  return { allowed: true, by };
}

/**
 * Việc cần quyền mà vai trò có thể không có (ví dụ hủy khoản đã thu cần quyền hoàn tiền, thu ngân
 * không có): có quyền đầy đủ thì làm ngay, không thì cần PIN của người có quyền đó.
 */
export async function authorizeWithManager(
  args: { req: Request; user: SessionUser; meta: RequestMeta },
  permission: string,
) {
  if (args.user.grants[permission] === "ALL") return null;
  const approval = approvalFromHeaders(args.req);
  if (!approval)
    throw new AppError("APPROVAL_REQUIRED", "Cần quản lý nhập PIN để duyệt thao tác này", {
      permission,
    });
  return verifyApprover(args.user.branchId, permission, approval, args.meta);
}
