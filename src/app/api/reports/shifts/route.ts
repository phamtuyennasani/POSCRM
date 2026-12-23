import { api } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { mapLimit } from "@/lib/map-limit";
import { P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { addDays } from "@/modules/reports/shared";
import { listShifts } from "@/modules/shifts/shifts";

// Ca trong 14 ngày gần nhất để chọn ở trang Báo cáo. Chỉ trả thông tin cần để chọn ca, giữ API vận hành ca trong
// mạng quán. Người chỉ xem được "ca của mình" thì chỉ thấy ca mình mở hoặc kết.
export const GET = api({ total: true }, async ({ branches }) => {
  const allowed = branches.filter((b) => b.grants[P.REPORT]);
  if (!allowed.length) throw forbidden();
  const lists = await mapLimit(allowed, async (b) => {
    // Mỗi chi nhánh có giờ cắt ngày riêng nên "hôm nay" tính riêng từng nơi
    const from = addDays(await today(b.branchId), -13);
    const rows = await listShifts(b.branchId, {
      from,
      onlyUser: b.grants[P.REPORT] === "ALL" ? undefined : b.userId,
    });
    return rows.map(({ id, name, status, openedBy, openedAt, closedAt }) => ({
      id,
      name,
      status,
      openedBy,
      openedAt,
      closedAt,
      // Xem gộp thì ghi ca của nơi nào, để mở báo cáo ca đúng chi nhánh
      ...(branches.length > 1 ? { branchId: b.branchId } : {}),
    }));
  });
  return { shifts: lists.flat().sort((a, b) => b.openedAt.localeCompare(a.openedAt)) };
});
