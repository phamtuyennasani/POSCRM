import { workplace } from "@/modules/auth/branch-access";
import { qrAttendanceEnabled, requireQrAttendance } from "./clock-config";
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { badRequest, forbidden, ruleViolation } from "@/lib/errors";
import { businessDay, localParts } from "@/lib/business-day";
import { getSetting } from "@/modules/settings/settings";
import { addDays } from "@/modules/reports/shared";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import { clock, day, minutes, money } from "./pay";
import { deviceCode, saveProof, type PunchProof } from "./clock-devices";
import { changePay, mutable, payCommands } from "./payroll";
import { P, type Grants, hasFull } from "@/modules/auth/permissions";
const id = z.string().length(26),
  text = z.string().trim().min(1);
const scheduleOperations = [
  z.object({
    op: z.literal("shift"),
    name: text.max(80),
    start: clock,
    end: clock,
    window: z.int().min(0).max(360),
    breakMin: z.int().min(0).max(240).default(0),
  }),
  z.object({
    op: z.literal("assign"),
    day,
    shiftId: id,
    employeeId: id,
    weeks: z.int().min(1).max(52).default(1),
  }),
  z.object({ op: z.literal("copy"), start: day }),
  z.object({ op: z.literal("change"), id, replace: id.optional(), swap: id.optional() }),
] as const;
export const scheduleCommand = z.discriminatedUnion("op", scheduleOperations);
export const staffCommand = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("employee"),
    name: text.max(120),
    title: text.max(100),
    userId: id.nullable(),
    joined: day,
  }),
  z.object({ op: z.literal("leave"), id }),
  ...scheduleOperations,
  z.object({
    op: z.literal("mark"),
    ids: z.array(id).min(1).max(150),
    status: z.enum(["WORK", "PAID", "UNPAID"]),
    arrived: clock.optional(),
    departed: clock.optional(),
    violation: z.string().trim().max(120).default(""),
    fine: money.default(0),
  }),
  z.object({
    op: z.literal("clock"),
    id,
    action: z.enum(["IN", "OUT"]),
    source: z.literal("QR"),
  }),
  ...payCommands,
]);
type Command = z.infer<typeof staffCommand>;
async function assign(tx: Tx, branchId: string, employeeId: string, shiftId: string, date: string) {
  await mutable(tx, branchId, date);
  const staff = await tx.employee.findFirst({ where: { branchId, id: employeeId } });
  const s = await tx.workShift.findFirst({ where: { branchId, id: shiftId } });
  if (!s || !staff || staff.joined > date || (staff.leftOn && staff.leftOn <= date))
    throw badRequest("Nhân viên hoặc ca làm không hợp lệ");
  const shifts = await tx.schedule.findMany({
    where: { branchId, employeeId, day: { gte: addDays(date, -1), lte: addDays(date, 1) } },
    include: { shift: true },
  });
  for (const row of shifts) {
    const off = row.day === date ? 0 : row.day < date ? -1440 : 1440;
    if (row.shift.start + off < s.end && row.shift.end + off > s.start)
      throw ruleViolation(staff.name + " trùng ca ngày " + date);
  }
  return (await tx.schedule.create({ data: { branchId, employeeId, day: date, shiftId } })).id;
}
function absoluteTime(normal: number, start: number, window: number) {
  if (normal < start - window && start >= 720) return normal + 1440;
  if (normal > start + 720 && normal - 1440 >= start - window) return normal - 1440;
  return normal;
}
async function apply(
  tx: Tx,
  a: AuditActor,
  d: Command,
  now: Date,
  zone: string,
  proof?: PunchProof,
) {
  const { branchId, userId } = a;
  const today = businessDay(now, "00:00", zone);
  if (!userId) throw forbidden();
  switch (d.op) {
    case "employee": {
      if (
        d.userId &&
        !(await tx.userBranchRole.count({
          where: {
            ...workplace(branchId),
            role: { branchId, deletedAt: null },
            userId: d.userId,
            user: { active: true, deletedAt: null },
          },
        }))
      )
        throw badRequest("Tài khoản không thuộc chi nhánh");
      return (
        await tx.employee.create({
          data: { branchId, name: d.name, title: d.title, userId: d.userId, joined: d.joined },
        })
      ).id;
    }
    case "leave": {
      const e = await tx.employee.findFirst({ where: { id: d.id, branchId, leftOn: null } });
      if (!e || e.userId === userId) throw ruleViolation("Không thể cho nghỉ tài khoản này");
      if (
        await tx.schedule.count({ where: { employeeId: e.id, day: { gte: today }, sheet: null } })
      )
        throw ruleViolation("Đổi hoặc bỏ các ca chưa làm trước khi cho nghỉ");
      await tx.employee.update({ where: { id: e.id }, data: { leftOn: today } });
      if (e.userId)
        await tx.session.updateMany({
          where: {
            branchId,
            OR: [{ userId: e.userId }, { dutyCashierId: e.userId }],
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
      return e.id;
    }
    case "shift": {
      const start = minutes(d.start),
        raw = minutes(d.end),
        end = raw + (raw < start ? 1440 : 0);
      if (end - start <= d.breakMin || end - start > 1080)
        throw badRequest("Giờ làm phải dài hơn giờ nghỉ và không quá 18 giờ");
      return (
        await tx.workShift.create({
          data: { branchId, name: d.name, start, end, window: d.window, breakMin: d.breakMin },
        })
      ).id;
    }
    case "assign": {
      let first = "";
      for (let i = 0; i < d.weeks; i++) {
        const created = await assign(tx, branchId, d.employeeId, d.shiftId, addDays(d.day, i * 7));
        if (!first) first = created;
      }
      return first;
    }
    case "copy": {
      const prev = await tx.schedule.findMany({
        where: { branchId, day: { gte: addDays(d.start, -7), lt: d.start } },
      });
      if (!prev.length) throw badRequest("Tuần trước chưa xếp lịch");
      for (const row of prev)
        await assign(tx, branchId, row.employeeId, row.shiftId, addDays(row.day, 7));
      return d.start;
    }
    case "change": {
      const ids = d.swap ? [d.id, d.swap] : [d.id];
      const shifts = await tx.schedule.findMany({
        where: { branchId, id: { in: ids }, sheet: null },
      });
      if (shifts.length !== ids.length || (d.replace && d.swap))
        throw ruleViolation("Chỉ đổi được ca chưa chấm công");
      const r = shifts.find((s) => s.id === d.id)!,
        other = shifts.find((s) => s.id !== d.id);
      for (const s of shifts) await mutable(tx, branchId, s.day);
      await tx.schedule.deleteMany({ where: { branchId, id: { in: ids } } });
      if (other) await assign(tx, branchId, r.employeeId, other.shiftId, other.day);
      const employee = other?.employeeId ?? d.replace;
      return employee ? assign(tx, branchId, employee, r.shiftId, r.day) : d.id;
    }
    case "mark":
    case "clock": {
      const ids = d.op === "mark" ? d.ids : [d.id];
      const rows = await tx.schedule.findMany({
        where: { branchId, id: { in: ids } },
        include: { shift: true, sheet: true, staff: true },
      });
      if (rows.length !== ids.length) throw badRequest("Lịch làm không còn tồn tại");
      for (const r of rows) {
        await mutable(tx, branchId, r.day);
        const s = r.shift;
        let arrived: number | null = null,
          departed: number | null = null;
        if (d.op === "clock") {
          if (!proof || r.staff.userId !== userId || r.staff.leftOn) throw forbidden();
          const parts = localParts(now, zone),
            m = parts.hour * 60 + parts.minute + (Date.parse(today) - Date.parse(r.day)) / 60000;
          if (m < s.start - s.window || m > s.end + s.window)
            throw ruleViolation("Ngoài khung giờ chấm công");
          if (d.action === "IN") {
            if (r.sheet) throw ruleViolation("Ca đã chấm công");
            arrived = m;
          } else {
            if (r.sheet?.arrived == null || r.sheet.departed != null || m <= r.sheet.arrived)
              throw ruleViolation("Kiểm tra lại giờ vào ca");
            arrived = r.sheet.arrived;
            departed = m;
          }
          await saveProof(tx, branchId, r.employeeId, r.id, d.action, proof, now);
        } else {
          if (d.fine && !d.violation) throw badRequest("Nhập loại vi phạm trước khi ghi tiền phạt");
          if (d.status === "WORK") {
            arrived = d.arrived ? absoluteTime(minutes(d.arrived), s.start, s.window) : s.start;
            departed = d.departed ? minutes(d.departed) : s.end;
            if (departed <= arrived) departed += 1440;
            if (
              departed <= arrived ||
              departed - arrived > 1440 ||
              arrived < s.start - s.window ||
              arrived > s.end ||
              departed > s.end + s.window
            )
              throw badRequest("Giờ vào, ra nằm ngoài khung chấm công của ca");
          }
        }
        const data = {
          status: d.op === "mark" ? d.status : "WORK",
          arrived,
          departed,
          source: d.op === "clock" ? d.source : "MANUAL",
          recordedBy: userId,
          violation: d.op === "mark" ? d.violation : "",
          fine: d.op === "mark" ? d.fine : 0,
        };
        await tx.timesheet.upsert({
          where: { scheduleId: r.id },
          create: { ...data, scheduleId: r.id },
          update: data,
        });
      }
      return ids[0];
    }
    default:
      return changePay(tx, a, d);
  }
}
export async function updateStaff(
  a: AuditActor,
  d: Command,
  key: string,
  grants: Grants,
  now = new Date(),
  proof?: PunchProof,
) {
  if (d.op === "clock") requireQrAttendance();
  const salary = ["pay", "advance", "period", "contract", "lock", "estimate"].includes(d.op);
  if (d.op !== "clock" && (!hasFull(grants, P.SYSTEM) || (salary && !hasFull(grants, P.PAYROLL))))
    throw forbidden();
  return commitStaff(a, d, key, now, salary, proof);
}

// Tuyến POS chỉ nhận lệnh xếp lịch đã kiểm tra, không cấp quyền hệ thống cho quản lý.
export async function updateSchedule(
  a: AuditActor,
  d: z.infer<typeof scheduleCommand>,
  key: string,
) {
  return commitStaff(a, scheduleCommand.parse(d), key, new Date(), false);
}

async function commitStaff(
  a: AuditActor,
  d: Command,
  key: string,
  now: Date,
  salary: boolean,
  proof?: PunchProof,
) {
  const zone = await getSetting(a.branchId, "day.timezone");
  const request = proof
    ? { ...d, device: proof.fingerprint, slot: proof.qrSlot, photoHash: proof.photoHash }
    : d;
  return runIdempotent(key, a, "staff." + d.op, request, async (tx) => {
    await tx.$queryRaw`SELECT id FROM branches WHERE id=${a.branchId} FOR UPDATE`;
    const id = await apply(tx, a, d, now, zone, proof);
    await writeAudit(tx, a, {
      action: "staff." + d.op,
      entityType: "staff",
      entityId: id,
      after: salary ? { id } : d,
      sensitive: true,
    });
    return { id };
  });
}
export async function roster(branchId: string, start: string, end: string) {
  const qrEnabled = qrAttendanceEnabled();
  const schedules = {
    where: { branchId, day: { gte: start, lte: end } },
    include: { shift: true, sheet: true },
    orderBy: [{ day: "asc" }, { shift: { start: "asc" } }],
  } satisfies Prisma.ScheduleFindManyArgs;
  const [staff, users, shifts, rows] = await Promise.all([
    prisma.employee.findMany({ where: { branchId }, orderBy: { name: "asc" } }),
    prisma.user.findMany({
      where: {
        deletedAt: null,
        active: true,
        branchRoles: { some: { ...workplace(branchId), role: { branchId, deletedAt: null } } },
      },
      select: { id: true, displayName: true },
    }),
    prisma.workShift.findMany({ where: { branchId }, orderBy: { start: "asc" } }),
    qrEnabled
      ? prisma.schedule.findMany({
          ...schedules,
          include: {
            ...schedules.include,
            proofs: {
              orderBy: { capturedAt: "asc" },
              select: {
                id: true,
                action: true,
                capturedAt: true,
                expiresAt: true,
                device: { select: { fingerprint: true } },
              },
            },
          },
        })
      : prisma.schedule
          .findMany(schedules)
          .then((items) => items.map((row) => ({ ...row, proofs: [] }))),
  ]);
  const now = Date.now();
  const tz = await getSetting(branchId, "day.timezone");
  const fmt = new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  });
  return {
    staff,
    users,
    shifts,
    start,
    end,
    qrAttendanceEnabled: qrEnabled,
    rows: rows.map(({ proofs, ...row }) => ({
      ...row,
      proofs: proofs.map((p) => ({
        id: p.id,
        action: p.action,
        time: fmt.format(p.capturedAt),
        deviceCode: deviceCode(p.device.fingerprint),
        available: p.expiresAt.getTime() > now,
      })),
    })),
  };
}
export async function salaries(branchId: string, grants: Grants) {
  if (!hasFull(grants, P.PAYROLL)) throw forbidden();
  const [staff, products, categories, accounts, periods, advances] = await Promise.all([
    prisma.employee.findMany({
      where: { branchId },
      include: { commissions: { orderBy: { effective: "desc" }, take: 1 } },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { branchId, deletedAt: null },
      select: { id: true, name: true },
    }),
    prisma.category.findMany({
      where: { branchId, deletedAt: null },
      select: { id: true, name: true },
    }),
    prisma.cashAccount.findMany({ where: { branchId }, select: { id: true, name: true } }),
    prisma.payroll.findMany({
      where: { branchId },
      orderBy: { start: "desc" },
      include: { items: true },
    }),
    prisma.wageAdvance.findMany({ where: { branchId }, orderBy: { day: "desc" }, take: 100 }),
  ]);
  return {
    staff,
    products,
    categories,
    accounts,
    periods,
    advances,
    manage: hasFull(grants, P.SYSTEM),
  };
}
