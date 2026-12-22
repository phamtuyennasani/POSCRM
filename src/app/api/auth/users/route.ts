import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import { prisma } from "@/lib/db";
import { publicApi } from "@/server/api";
import { isAppRequest } from "@/server/auth";
import { deviceKeyOf, deviceRequired } from "@/server/device";
import { approvedDevice } from "@/modules/auth/devices";
import { defaultBranch } from "@/modules/auth/login";
import { loginUsers } from "@/modules/auth/screen-lock";

// Trước khi đăng nhập web chỉ công bố tên chi nhánh, không trả danh sách nhân viên hay số liệu ca.
export const GET = publicApi(async ({ req }) => {
  const branch = await defaultBranch();
  const multiple = (await prisma.branch.count({ where: { active: true, deletedAt: null } })) > 1;
  // Vào bằng tên miền: chỉ máy đã duyệt mới nhận tên nhân viên, theo chi nhánh đang dùng máy (8A.4).
  if (deviceRequired(req)) {
    const device = await approvedDevice(deviceKeyOf(req));
    return {
      branch: { id: device?.branchId ?? branch.id, name: branch.name },
      qrAttendanceEnabled: qrAttendanceEnabled(),
      multiple,
      deviceApproved: !!device,
      users: device && isAppRequest(req) ? await loginUsers(device.branchId, true) : [],
    };
  }
  return {
    branch: { id: branch.id, name: branch.name },
    qrAttendanceEnabled: qrAttendanceEnabled(),
    multiple,
    // Trước đăng nhập chưa xác định được cơ sở của nhân viên.
    users: !multiple && isAppRequest(req) ? await loginUsers(branch.id, true) : [],
  };
});
