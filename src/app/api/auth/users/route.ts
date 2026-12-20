import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import { prisma } from "@/lib/db";
import { publicApi } from "@/server/api";
import { isAppRequest } from "@/server/auth";
import { defaultBranch } from "@/modules/auth/login";
import { loginUsers } from "@/modules/auth/screen-lock";

// Trước khi đăng nhập web chỉ công bố tên chi nhánh, không trả danh sách nhân viên hay số liệu ca.
export const GET = publicApi(async ({ req }) => {
  const branch = await defaultBranch();
  const multiple = (await prisma.branch.count({ where: { active: true, deletedAt: null } })) > 1;
  return {
    branch: { id: branch.id, name: branch.name },
    qrAttendanceEnabled: qrAttendanceEnabled(),
    multiple,
    // Trước đăng nhập chưa xác định được cơ sở của nhân viên.
    users: !multiple && isAppRequest(req) ? await loginUsers(branch.id, true) : [],
  };
});
