import { beforeAll, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { currentDay } from "@/modules/inventory/ledger";
import { staffCommand, updateStaff } from "@/modules/staff/service";
import { P } from "@/modules/auth/permissions";
import { GET } from "@/app/api/admin/staff/route";
import { addItems, openOrder } from "@/modules/orders/orders";
import { collectPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { createRefund } from "@/modules/refunds/refunds";
import { ensureOpenShift, ensureSeed, userId, request, noParams } from "./helpers";
import { createSession } from "@/modules/auth/session";
import { addDays } from "@/modules/reports/shared";
let branchId: string, admin: string, today: string;
const grants = { [P.SYSTEM]: "ALL", [P.PAYROLL]: "ALL" } as const;
const actor = () => ({ branchId, userId: admin, userName: "Minh" });
async function run(data: unknown, key = newId()) {
  return (await updateStaff(actor(), staffCommand.parse(data), key, grants)).id;
}
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  admin = await userId("minh");
  today = await currentDay(branchId);
  await ensureOpenShift(actor());
});
it("T5.1 từ chối trùng ca qua đêm, chấm hàng loạt và chuyển ca chưa làm", async () => {
  const day = addDays(today, 14);
  const make = (name: string) =>
    run({ op: "employee", name, title: "Bếp", userId: null, joined: today });
  const e = await make("Hải"),
    b = await make("Lan");
  const night = await run({
    op: "shift",
    name: "Ca đêm",
    start: "22:00",
    end: "06:00",
    window: 45,
  });
  const next = await run({
    op: "shift",
    name: "Sáng sớm",
    start: "05:00",
    end: "10:00",
    window: 10,
  });
  const id = await run({ op: "assign", day, shiftId: night, employeeId: e, weeks: 2 });
  await expect(
    run({ op: "assign", day: addDays(day, 1), shiftId: next, employeeId: e }),
  ).rejects.toThrow("trùng ca");
  const replaced = await run({ op: "change", id, replace: b });
  const [other] = await prisma.schedule.findMany({ where: { employeeId: e } });
  await run({
    op: "mark",
    ids: [replaced, other.id],
    status: "WORK",
    arrived: "22:05",
    departed: "06:10",
  });
  expect(
    await prisma.timesheet.count({
      where: { scheduleId: { in: [replaced, other.id] }, departed: 1810 },
    }),
  ).toBe(2);
  await expect(run({ op: "change", id: replaced, replace: e })).rejects.toThrow("chưa chấm");
});
it("T5.3–T5.4 bán và hoàn, ứng lương, tính lại, khóa kỳ và trả song song", async () => {
  const staffId = await userId("tuan");
  const employeeId = await run({
    op: "employee",
    name: "Tuấn",
    title: "Phục vụ",
    userId: staffId,
    joined: today,
  });
  const cat = await prisma.category.create({ data: { branchId, name: "Nhóm tính lương" } });
  const p = await prisma.product.create({
    data: { branchId, name: "Cà phê thử", categoryId: cat.id, price: 100000, code: "TESTWAGE" },
  });
  const accountId = (
    await prisma.cashAccount.create({ data: { branchId, kind: "CASH", name: "Quỹ lương thử" } })
  ).id;
  const methodId = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  const order = await openOrder(actor(), { type: "TAKEAWAY", staffId });
  const { itemIds } = await addItems(actor(), order.id, null, [{ productId: p.id, quantity: 2 }]);
  const sale = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  await collectPayment(actor(), order.id, null, {
    methodId,
    amount: sale.total,
    print: false,
    openDrawer: false,
  });
  await createRefund(actor(), null, {
    orderId: order.id,
    methodId,
    reason: "Khách trả một",
    lines: [{ id: itemIds[0], quantity: 1 }],
    print: false,
  });
  await run({
    op: "contract",
    employeeId,
    effective: today,
    basis: "FIXED",
    rate: 1000000,
    targets: [{ kind: "CATEGORY", id: cat.id, amount: 2500 }],
  });
  const id = await run({ op: "period", start: today, end: today });
  await run({ op: "estimate", id });
  const key = newId(),
    advance = { op: "advance", amount: 300000, employeeId, accountId };
  await run(advance, key);
  await run(advance, key);
  await expect(run({ op: "lock", id })).rejects.toThrow("tạm tính lại");
  await run({ op: "estimate", id });
  await run({ op: "lock", id });
  const line = await prisma.payrollItem.findFirstOrThrow({ where: { payrollId: id, employeeId } });
  expect(line.net).toBe(702500);
  await expect(run({ op: "estimate", id })).rejects.toThrow("đã chốt");
  await expect(run(advance)).rejects.toThrow("đã chốt");
  await Promise.all([
    run({ op: "pay", id: line.id, accountId }),
    run({ op: "pay", id: line.id, accountId }),
  ]);
  expect(
    await prisma.cashEntry.count({ where: { accountId, sourceId: line.id, amount: -702500 } }),
  ).toBe(1);
  expect(await prisma.cashEntry.count({ where: { accountId, source: "SALARY" } })).toBe(2);
});
it("T5.5 không đọc lương qua API khi chỉ có quyền thu ngân", async () => {
  const { token } = await createSession({ branchId, userId: await userId("mai"), hours: 1 });
  const res = await GET(request("/api/admin/staff", { token }), noParams);
  expect(res.status).toBe(403);
  expect(await res.text()).not.toContain("net");
});

it("T5.1 chỉ người được xếp ca mới chấm được trong khung giờ cho phép", async ({
  onTestFinished,
}) => {
  vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "true");
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const day = addDays(today, 3),
    uid = await userId("mai");
  const employeeId = await run({
    op: "employee",
    name: "Mai",
    title: "Thu ngân",
    userId: uid,
    joined: today,
  });
  const shiftId = await run({
    op: "shift",
    name: "Ca quầy",
    start: "08:00",
    end: "16:00",
    window: 15,
  });
  const id = await run({ op: "assign", day, employeeId, shiftId });
  const fingerprint = "a".repeat(64);
  await prisma.clockDevice.create({
    data: { branchId, employeeId, fingerprint, state: "APPROVED" },
  });
  const clock = (action: "IN" | "OUT", time: string, userId = uid) =>
    updateStaff(
      { ...actor(), userId },
      { op: "clock", id, source: "QR", action },
      newId(),
      {},
      new Date(day + "T" + time + ":00+07:00"),
      {
        fingerprint,
        qrSlot: action === "IN" ? 1 : 2,
        expiresAt: Date.parse(day + "T20:00:00+07:00"),
        jpeg: Buffer.from(action),
        photoHash: action.padEnd(64, "0"),
      },
    );
  await expect(clock("IN", "07:44")).rejects.toThrow("khung giờ");
  await expect(clock("IN", "08:00", admin)).rejects.toThrow("quyền");
  await clock("IN", "08:05");
  await expect(clock("IN", "08:06")).rejects.toThrow("đã chấm");
  vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "false");
  await expect(clock("OUT", "16:05")).rejects.toThrow("đang tắt");
  vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "true");
  await clock("OUT", "16:05");
  expect(await prisma.timesheet.findUnique({ where: { scheduleId: id } })).toMatchObject({
    arrived: 485,
    departed: 965,
    source: "QR",
    recordedBy: uid,
  });
});
