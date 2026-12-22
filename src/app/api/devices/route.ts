import { api } from "@/server/api";
import { deviceKeyOf } from "@/server/device";
import { listDevices } from "@/modules/auth/devices";

// Máy chờ duyệt và máy đang dùng (8A.3). Quyền theo vai trò quản lý chi nhánh, kiểm tra trong listDevices.
export const GET = api({}, ({ req, user }) => listDevices(user, deviceKeyOf(req)));
