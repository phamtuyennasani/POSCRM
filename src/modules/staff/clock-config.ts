import "server-only";
import { notFound } from "@/lib/errors";

// Cấu hình riêng cho từng nơi triển khai. Chỉ bật khi đơn vị chọn chấm công bằng QR.
export function qrAttendanceEnabled() {
  return process.env.POS_QR_ATTENDANCE_ENABLED === "true";
}

export function requireQrAttendance() {
  if (!qrAttendanceEnabled()) throw notFound("Chấm công bằng QR đang tắt.");
}
