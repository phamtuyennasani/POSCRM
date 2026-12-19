import { z } from "zod";
import { prisma } from "@/lib/db";
import { badRequest, forbidden } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { addDays } from "@/modules/reports/shared";
import { checkCredentials, defaultBranch } from "@/modules/auth/login";
import { publicApi, readJson } from "@/server/api";
import { metaFromRequest } from "@/server/auth";
import { isLocal, limit } from "@/modules/access/zone";
import { updateStaff } from "@/modules/staff/service";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
const schema = z.object({
  username: z.string().trim().min(1).max(50),
  pin: z.string().regex(/^\d{4}$/),
  action: z.enum(["IN", "OUT"]),
  source: z.enum(["PIN", "QR"]),
  id: z.string().length(26).optional(),
});
export const POST = publicApi(async ({ req }) => {
  if (!isLocal(req)) throw forbidden("Chỉ chấm công tại mạng nội bộ của quán");
  const { ip } = metaFromRequest(req);
  const key = idempotencyKeyFrom(req);
  if (!key || !limit("clock:" + ip, 40)) throw badRequest("Vui lòng thử lại sau");
  const d = await readJson(req, schema);
  const { id: branchId } = await defaultBranch();
  const { user, settings } = await checkCredentials(
    { branchId, username: d.username, secret: d.pin },
    { ip, purpose: "login" },
  );
  if (user.loginMethod !== "PIN") throw forbidden();
  const today = businessDay(new Date(), "00:00", settings["day.timezone"]);
  const shifts = await prisma.schedule.findMany({
    where: {
      branchId,
      staff: { userId: user.id, leftOn: null },
      day: { gte: addDays(today, -1), lte: addDays(today, 1) },
    },
    include: { shift: true, sheet: true },
  });
  if (!d.id)
    return {
      rows: shifts.map((r) => ({
        id: r.id,
        name: r.shift.name,
        day: r.day,
        start: r.shift.start,
        end: r.shift.end,
        action: !r.sheet
          ? "IN"
          : r.sheet.status === "WORK" && r.sheet.departed == null
            ? "OUT"
            : "DONE",
      })),
    };
  if (!shifts.some((s) => s.id === d.id)) throw forbidden();
  return updateStaff(
    { branchId, userId: user.id, userName: user.displayName, ip },
    { op: "clock", action: d.action, id: d.id, source: d.source },
    key,
    {},
  );
});
