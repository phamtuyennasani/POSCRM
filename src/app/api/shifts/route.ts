import { mapLimit } from "@/lib/map-limit";
import { api, readJson } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { listShifts, openShift } from "@/modules/shifts/shifts";
import { openShiftSchema } from "@/modules/shifts/shared";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Danh sách ca (1B.4.5): người chỉ có quyền xem báo cáo "chỉ ca của mình" thấy ca mình mở hoặc kết. Trang Quản lý
// đang xem tất cả chi nhánh thì gộp ca của mọi nơi, mới nhất trước.
export const GET = api({ total: true }, async ({ req, branches }) => {
  const allowed = branches.filter((b) => b.grants[P.REPORT]);
  if (!allowed.length) throw forbidden("Bạn không có quyền xem danh sách ca");
  const q = new URL(req.url).searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  const lists = await mapLimit(allowed, (b) =>
    listShifts(b.branchId, {
      from: DAY.test(from) ? from : undefined,
      to: DAY.test(to) ? to : undefined,
      onlyUser: b.grants[P.REPORT] === "OWN" ? b.userId : undefined,
    }),
  );
  return { shifts: lists.flat().sort((x, y) => y.openedAt.localeCompare(x.openedAt)) };
});

// Mở ca (1B.4.2): nhập tiền đầu ca. Mỗi lúc chỉ một ca đang mở cho cả quán.
export const POST = api({ permission: P.PAYMENT }, async ({ req, actor }) =>
  openShift(actor, await readJson(req, openShiftSchema), idempotencyKeyFrom(req)),
);
