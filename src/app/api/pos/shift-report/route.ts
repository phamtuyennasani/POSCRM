import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { shiftReport } from "@/modules/reports/sales";
import { shiftStatus } from "@/modules/shifts/shifts";

// Máy chủ tự xác định ca đang mở. POS không nhận mã ca hoặc khoảng ngày từ trình duyệt.
export const GET = api({ shiftLead: true, permission: P.PAYMENT }, async ({ user }) => {
  const shift = await shiftStatus(user.branchId);
  if (!shift) return { report: null };
  const report = await shiftReport(user.branchId, shift.id);
  return { report: report.shifts[0]?.status === "OPEN" ? report : null };
});
