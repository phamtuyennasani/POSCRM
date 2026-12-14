import { api } from "@/server/api";
import { approversFor } from "@/server/auth";
import { badRequest } from "@/lib/errors";
import { PERMISSION_CODES } from "@/modules/auth/permissions";

// Danh sách người duyệt được một quyền, cho hộp thoại "nhập PIN quản lý" (0.3.7).
export const GET = api({}, async ({ req, user }) => {
  const permission = new URL(req.url).searchParams.get("permission") ?? "";
  if (!PERMISSION_CODES.has(permission)) throw badRequest("Quyền không hợp lệ");
  return { approvers: await approversFor(user.branchId, permission) };
});
