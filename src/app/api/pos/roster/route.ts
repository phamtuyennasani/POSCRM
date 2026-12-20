import { api, readJson } from "@/server/api";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { badRequest } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { getSetting } from "@/modules/settings/settings";
import { scheduleCommand, updateSchedule } from "@/modules/staff/service";
import { day } from "@/modules/staff/pay";
import { addDays } from "@/modules/reports/shared";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

const access = { shiftLead: true, permission: P.ORDER };
async function weekPlan(branchId: string, req: Request) {
  const today = businessDay(new Date(), "00:00", await getSetting(branchId, "day.timezone"));
  const date = day.parse(new URL(req.url).searchParams.get("day") ?? today);
  const start = addDays(date, -((new Date(date).getUTCDay() + 6) % 7)),
    end = addDays(start, 6);
  const [staff, shifts, rows] = await Promise.all([
    prisma.employee.findMany({
      where: { branchId, joined: { lte: end }, OR: [{ leftOn: null }, { leftOn: { gt: start } }] },
      select: { id: true, name: true, title: true, joined: true, leftOn: true },
      orderBy: { name: "asc" },
    }),
    prisma.workShift.findMany({
      where: { branchId },
      select: { id: true, name: true, start: true, end: true },
      orderBy: { start: "asc" },
    }),
    prisma.schedule.findMany({
      where: { branchId, day: { gte: start, lte: end } },
      select: {
        id: true,
        employeeId: true,
        day: true,
        shiftId: true,
        sheet: { select: { scheduleId: true } },
      },
      orderBy: [{ day: "asc" }, { shift: { start: "asc" } }],
    }),
  ]);
  return {
    today,
    start,
    end,
    staff,
    shifts,
    rows: rows.map(({ sheet, ...row }) => ({ ...row, locked: !!sheet })),
  };
}
export type WeekPlan = Awaited<ReturnType<typeof weekPlan>>;
export const GET = api(access, async ({ req, user }) => weekPlan(user.branchId, req));
export const POST = api(access, async ({ req, actor }) => {
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã thao tác");
  return updateSchedule(actor, await readJson(req, scheduleCommand), key);
});
