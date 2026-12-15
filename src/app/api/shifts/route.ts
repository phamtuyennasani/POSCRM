import { api, readJson } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { listShifts, openShift } from "@/modules/shifts/shifts";
import { openShiftSchema } from "@/modules/shifts/shared";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Danh sách ca (1B.4.5): người chỉ có quyền xem báo cáo "chỉ ca của mình" thấy ca mình mở hoặc kết.
export const GET = api({}, async ({ req, user }) => {
  const scope = user.grants[P.REPORT];
  if (!scope) throw forbidden("Bạn không có quyền xem danh sách ca");
  const q = new URL(req.url).searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  return {
    shifts: await listShifts(user.branchId, {
      from: DAY.test(from) ? from : undefined,
      to: DAY.test(to) ? to : undefined,
      onlyUser: scope === "OWN" ? user.userId : undefined,
    }),
  };
});

// Mở ca (1B.4.2): nhập tiền đầu ca. Mỗi lúc chỉ một ca đang mở cho cả quán.
export const POST = api({ permission: P.PAYMENT }, async ({ req, actor }) =>
  openShift(actor, await readJson(req, openShiftSchema), idempotencyKeyFrom(req)),
);
