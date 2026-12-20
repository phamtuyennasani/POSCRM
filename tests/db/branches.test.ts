import { currentShift } from "@/modules/shifts/shifts";
import { requestDevice, decideDevice } from "@/modules/staff/clock-devices";
import { GET as loginList } from "@/app/api/auth/users/route";
import { receiveBranchCredit } from "@/modules/guest/credit";
import { createUser, updateUser, setUserActive, unlockUser } from "@/modules/users/users";
import { login } from "@/modules/auth/login";
import { findSession } from "@/modules/auth/session";
import { beforeAll, it, expect, vi } from "vitest";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ensureSeed, userId, request, noParams } from "./helpers";
import { manageBranch, memberships, branchAction, branchDesk } from "@/modules/extensions/branches";
import { hubStatus, syncLocal, receiveLocal, centralTotals } from "@/modules/extensions/hub";
import { adjust, accountInfo } from "@/modules/crm/accounts";
import { getSettings } from "@/modules/settings/settings";
import { currentDay } from "@/modules/inventory/ledger";
import { openOrder } from "@/modules/orders/orders";
import { getOrder } from "@/modules/orders/queries";
import { execute } from "@/modules/inventory/commands";
import { commandSchema } from "@/modules/inventory/schemas";
let b: string, c: string, u: string, day: string;
const a = (branchId: string) => ({ branchId, userId: u, userName: "Minh", roleCode: "OWNER" });
const action = (branchId: string, d: object, key = newId()) =>
  manageBranch(a(branchId), branchAction.parse(d), key);
const inventory = async (branchId: string, d: unknown) =>
  (await execute(a(branchId), commandSchema.parse(d), newId(), { admin: true, finance: true })).id;
beforeAll(async () => {
  b = (await ensureSeed()).branch.id;
  u = await userId("minh");
  day = await currentDay(b);
  c = (
    await action(b, {
      op: "create",
      name: "Cơ sở hai",
      code: "T6H",
      address: "22 Phố Thử",
      phone: "",
      taxCode: "",
    })
  ).id;
});
it("T6H.6 Chặn chi nhánh chưa phân, giữ địa chỉ xuất hóa đơn và bản sao thực đơn", async () => {
  expect((await memberships(u)).map((o) => o.id)).toContain(c);
  expect(await memberships(newId())).toEqual([]);
  const cashierRole = await prisma.role.findFirstOrThrow({
    where: { branchId: b, code: "CASHIER" },
  });
  const profile = {
    username: "t6h.move",
    displayName: "Nhân viên chuyển",
    loginMethod: "PIN" as const,
    secret: "1212",
    ownDataOnly: false,
    roleId: cashierRole.id,
  };
  const cashier = (await createUser(a(b), profile)).id;
  const previous = await login({ username: profile.username, secret: profile.secret });
  const employee = await prisma.employee.create({
    data: {
      branchId: b,
      userId: cashier,
      name: profile.displayName,
      title: "Thu ngân",
      joined: day,
    },
  });
  expect((await memberships(cashier)).some((row) => row.id === c)).toBe(false);
  const role = await prisma.role.findFirstOrThrow({ where: { branchId: c, code: "WAITER" } });
  const move = { op: "assign", userId: cashier, roleId: role.id, dest: c };
  await expect(action(b, { ...move, userId: u })).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(action(b, { ...move, roleId: cashierRole.id })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  const key = newId();
  await action(b, move, key);
  await action(b, move, key);
  expect(await findSession(previous.token)).toBeNull();
  expect(await memberships(cashier)).toEqual([expect.objectContaining({ id: c, role: role.name })]);
  expect(
    (await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).leftOn,
  ).toBeTruthy();
  expect(await prisma.employee.findMany({ where: { userId: cashier, leftOn: null } })).toEqual([
    expect.objectContaining({ branchId: c }),
  ]);
  const credentials = { username: profile.username, secret: profile.secret };
  await expect(login(credentials)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(login({ ...credentials, branchId: b })).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(
    login({
      ...credentials,
      client: "app",
      branchCode: (await prisma.branch.findUniqueOrThrow({ where: { id: b } })).code,
    }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  const access = await login({ ...credentials, client: "app" });
  expect(await findSession(access.token)).toMatchObject({ branchId: c, roleCode: "WAITER" });
  await expect(updateUser(a(b), cashier, profile)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(setUserActive(a(b), cashier, false)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(unlockUser(a(b), cashier)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await action(c, { op: "assign", dest: b, userId: cashier, roleId: cashierRole.id });
  expect((await login(credentials)).session.branchId).toBe(b);
  expect(await findSession(access.token)).toBeNull();
  expect(await prisma.employee.count({ where: { userId: cashier, leftOn: null } })).toBe(1);
  expect((await getSettings(c))["store.address"]).toBe("22 Phố Thử");
  await expect(
    manageBranch({ ...a(b), userId: newId() }, { op: "copy", dest: c }, newId()),
  ).rejects.toThrow();
  await expect(branchDesk({ ...a(b), roleCode: "CASHIER" })).rejects.toThrow();
  const category = await prisma.category.create({ data: { branchId: b, name: "Thử chuyển menu" } });
  const product = await prisma.product.create({
    data: { branchId: b, categoryId: category.id, code: "T6HP", name: "Nước", price: 16000 },
  });
  await action(b, { op: "copy", dest: c });
  await prisma.product.update({ where: { id: product.id }, data: { price: 20000 } });
  await action(b, { op: "copy", dest: c });
  const copies = await prisma.product.findMany({ where: { branchId: c, code: product.code } });
  expect(copies).toHaveLength(1);
  expect(copies[0].price).toBe(20000);
  expect(copies[0].categoryId).not.toBe(product.categoryId);
}, 35000);
it("T6H.4 Dùng chung điểm, thẻ, không chi quá số dư khi hai nơi đổi cùng lúc", async ({
  onTestFinished,
}) => {
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const phone = "0981234567";
  const customer = await prisma.customer.create({
    data: { branchId: b, name: "Khách liên kết", phone },
  });
  const points = (branchId: string, customerId: string, amount: number) =>
    adjust(a(branchId), { kind: "POINTS", customerId, amount, reason: "Thử hai cơ sở" }, newId());
  await points(b, customer.id, 100);
  const card = await prisma.prepaidCard.create({
    data: { branchId: b, customerId: customer.id, code: "T6H-TEST" },
  });
  await prisma.prepaidTransaction.create({
    data: {
      branchId: b,
      customerId: customer.id,
      cardId: card.id,
      amount: 120000,
      createdBy: u,
      kind: "SELL",
      reason: "Thử thẻ",
    },
  });
  await action(b, { op: "share", dest: c, phone });
  const other = await prisma.customer.findFirstOrThrow({ where: { branchId: c, phone } });
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "false");
  expect(await accountInfo(c, other.id)).toMatchObject({ points: 100, cards: [] });
  expect((await accountInfo(b, customer.id)).cards).toEqual([]);
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "true");
  expect((await accountInfo(c, other.id)).cards[0].balance).toBe(120000);
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "false");
  const results = await Promise.allSettled([points(b, customer.id, -70), points(c, other.id, -70)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await accountInfo(c, other.id)).points).toBe(30);
  expect((await accountInfo(b, customer.id)).points).toBe(30);
});
it("T6H.5 Chuyển 4 kg, thực nhận 3,8 kg, có chênh lệch và không nhận lại", async () => {
  for (const branchId of [b, c])
    await inventory(branchId, { op: "policy", enabled: true, allowNegative: false });
  try {
    const id = await inventory(b, {
      op: "ingredient",
      kind: "RAW",
      name: "Thử 6H",
      code: "NG6H",
      groupName: "Mẫu",
      unit: "kg",
      costMode: "AVERAGE",
      unitCost: 10000,
    });
    await inventory(b, { op: "count", lines: [{ ingredientId: id, actual: 10000 }] });
    const transferId = (await action(b, { op: "send", dest: c, items: [{ id, qty: 4000 }] })).id;
    const r = await prisma.stockTransferItem.findFirstOrThrow({ where: { transferId } });
    const receive = { op: "receive", transferId, items: [{ id: r.id, qty: 3800 }] };
    await action(c, receive);
    await expect(action(c, receive)).rejects.toThrow();
    const rows = await prisma.stockMovement.findMany({ where: { sourceId: transferId } });
    expect(Number(rows.find((r) => r.branchId === b)?.qtyMilli)).toBe(-4000);
    expect(Number(rows.find((r) => r.branchId === c)?.qtyMilli)).toBe(3800);
    const stock = (await branchDesk(a(b))).report.inventory.filter((i) => i.code === "NG6H");
    expect(stock.find((r) => r.branchId === b)?.qty).toBe(6000);
    expect(stock.find((r) => r.branchId === c)?.qty).toBe(3800);

    expect(
      (await prisma.stockTransferItem.findUniqueOrThrow({ where: { id: r.id } })).received,
    ).toBe(3800);
  } finally {
    await prisma.stockPolicy.updateMany({
      where: { branchId: { in: [b, c] } },
      data: { enabled: false },
    });
  }
});
it("T6H.1–3 Hai nguồn, ngắt nhận giả lập, gửi bù và phát lại một gói", async () => {
  const hub = (id: string, hold: boolean, enabled = true) =>
    action(id, { op: "hub", from: day, to: day, enabled, hold });
  const open = (branchId: string) => openOrder(a(branchId), { type: "TAKEAWAY" });
  const [x, y] = await Promise.all([open(b), open(c)]);
  await expect(getOrder(c, x.id)).rejects.toThrow();
  try {
    await Promise.all([hub(b, true), hub(c, false)]);
    expect((await hubStatus(prisma, b)).hold).toBe(true);
    const ref = "ORDER/" + x.id,
      where = { branchId: b, ref };
    expect(await prisma.hubRecord.count({ where })).toBe(0);
    await prisma.syncLog.updateMany({ where, data: { createdAt: new Date(Date.now() - 3600000) } });
    await syncLocal(b);
    expect(await receiveLocal(b)).toBe(0);
    await hub(b, false);
    expect(await prisma.hubRecord.count({ where })).toBe(1);
    await prisma.syncLog.updateMany({ where, data: { sentAt: null } });
    await receiveLocal(b);
    expect(await prisma.hubRecord.count({ where })).toBe(1);
    expect(await prisma.hubRecord.count({ where: { branchId: c, ref: "ORDER/" + y.id } })).toBe(1);
    expect(await centralTotals([b, c], day)).toHaveLength(2);
  } finally {
    await hub(b, false, false);
    await hub(c, false, false);
  }
}, 45000);

it("Sao chép combo hai lần vẫn giữ đúng cỡ đã xóa mà không đưa cỡ đó ra bán", async () => {
  const category = await prisma.category.create({ data: { branchId: b, name: "Cỡ trong combo" } });
  const product = await prisma.product.create({
    data: { branchId: b, categoryId: category.id, code: "T6H-SIZE", name: "Trà", price: 30000 },
  });
  const deletedAt = new Date();
  const variant = (name: string) =>
    prisma.productVariant.create({
      data: { productId: product.id, name, price: 35000, deletedAt },
    });
  const fixed = await variant("L"),
    optional = await variant("M");
  await variant("Không dùng");
  await prisma.product.create({
    data: {
      branchId: b,
      categoryId: category.id,
      code: "T6H-COMBO",
      name: "Trà theo nhóm",
      kind: "COMBO",
      price: 65000,
      comboItems: { create: { productId: product.id, variantId: fixed.id } },
      comboGroups: {
        create: {
          name: "Chọn thêm",
          items: { create: { productId: product.id, variantId: optional.id } },
        },
      },
    },
  });
  for (let run = 0; run < 2; run++) await action(b, { op: "copy", dest: c });
  const copied = await prisma.product.findFirstOrThrow({
    where: { branchId: c, code: product.code },
    include: { variants: true },
  });
  expect(copied.variants).toHaveLength(2);
  for (const v of copied.variants) {
    expect(v.deletedAt).not.toBeNull();
    expect(v.active).toBe(false);
  }
  const combo = await prisma.product.findFirstOrThrow({
    where: { branchId: c, code: "T6H-COMBO" },
    include: {
      comboItems: { include: { variant: true } },
      comboGroups: { include: { items: { include: { variant: true } } } },
    },
  });
  expect(combo.comboItems[0].variant).toMatchObject({ productId: copied.id, name: "L" });
  expect(combo.comboGroups[0].items[0].variant).toMatchObject({ productId: copied.id, name: "M" });
}, 35000);

it("Hồ sơ không có tài khoản chuyển được sau khi đã xử lý ca làm, không để lại hai hồ sơ đang làm", async () => {
  const person = await prisma.employee.create({
    data: { branchId: b, joined: day, name: "Bếp phụ", title: "Sơ chế" },
  });
  const move = { op: "moveStaff", employeeId: person.id, dest: c };
  const shift = await prisma.workShift.create({
    data: { branchId: b, name: "Ca thử", start: 480, end: 720, window: 10, breakMin: 0 },
  });
  const booking = await prisma.schedule.create({
    data: { branchId: b, day: "2098-09-19", employeeId: person.id, shiftId: shift.id },
  });
  await expect(action(b, move)).rejects.toMatchObject({ code: "RULE_VIOLATION" });
  await prisma.schedule.delete({ where: { id: booking.id } });
  const results = await Promise.allSettled([action(b, move), action(b, move)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await prisma.employee.count({ where: { branchId: c, name: person.name, leftOn: null } }),
  ).toBe(1);
  expect(await prisma.employee.count({ where: { id: person.id, leftOn: null } })).toBe(0);
});
it("Doanh thu trực tiếp, lịch hẹn theo ngày địa phương và phạm vi của admin", async () => {
  const day = "2037-03-15",
    at = new Date(day + "T10:00:00+07:00");
  const stranger = await prisma.branch.create({
    data: { name: "Ngoài quyền quản trị", code: "OUT6H" },
  });
  for (const [branchId, total] of [
    [b, 100000],
    [c, 200000],
    [stranger.id, 700000],
  ] as const) {
    const sale = await prisma.order.create({
      data: {
        branchId,
        code: "CN-REPORT",
        businessDay: day,
        status: "COMPLETED",
        total,
        completedAt: at,
      },
    });
    await prisma.order.create({
      data: { branchId, code: "CN-OPEN", businessDay: day, status: "OPEN", total: 1000 },
    });
    const customer = await prisma.customer.create({
      data: { branchId, name: "Đặt bàn " + total, phone: "0900000098" },
    });
    for (const status of ["BOOKED", "CANCELLED"])
      await prisma.reservation.create({
        data: {
          branchId,
          status,
          customerId: customer.id,
          guests: 3,
          startAt: new Date(day + "T01:00:00+07:00"),
          endAt: at,
          note: "",
          createdBy: u,
        },
      });
    if (branchId === c) {
      const shift = await prisma.shift.create({
        data: {
          branchId,
          code: "CA-REPORT",
          businessDay: day,
          dayIndex: 1,
          status: "CLOSED",
          openingCash: 0,
          openedBy: u,
        },
      });
      await prisma.refund.create({
        data: {
          branchId,
          orderId: sale.id,
          shiftId: shift.id,
          businessDay: day,
          amount: 25000,
          methodId: newId(),
          kind: "CASH",
          methodName: "Tiền mặt",
          code: "HT-REPORT",
          createdBy: u,
          reason: "Trả món",
        },
      });
    }
  }
  const { report } = await branchDesk(a(b), day);
  expect(report.totals).toMatchObject({
    orders: 2,
    gross: 300000,
    refunded: 25000,
    net: 275000,
    bookings: 2,
    guests: 6,
  });
  expect(report.rows.map((r) => r.branchId)).not.toContain(stranger.id);
  const only = (await branchDesk(a(b), day, c)).report;
  expect(only.totals).toMatchObject({ orders: 1, net: 175000, bookings: 1, guests: 3 });
  expect(only.appointments).toEqual([expect.objectContaining({ branchId: c, time: "01:00" })]);
  expect(only.staff.every((p) => p.branchId === c)).toBe(true);
  expect(only.inventory.every((i) => i.branchId === c)).toBe(true);
  await expect(branchDesk(a(b), day, stranger.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(branchDesk({ ...a(b), roleCode: "MANAGER" }, day)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(action(b, { op: "copy", dest: stranger.id })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});

it("Báo có nhiều cơ sở bắt buộc có mã chi nhánh, không tự ghi vào nơi đầu tiên", async () => {
  const payment = {
    reference: newId(),
    memo: "KHONG-KHOP",
    amount: 65000,
    direction: "IN" as const,
    currency: "VND" as const,
  };
  await expect(receiveBranchCredit(payment)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(receiveBranchCredit({ ...payment, branchCode: "MISSING" })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  await receiveBranchCredit({ ...payment, branchCode: "T6H" });
  expect(await prisma.bankCredit.findMany({ where: { reference: payment.reference } })).toEqual([
    expect.objectContaining({ branchId: c }),
  ]);
});

it("Tài khoản nhân viên có hai phân công cũ phải được admin chốt lại nơi làm việc", async () => {
  const source = await prisma.role.findFirstOrThrow({ where: { branchId: b, code: "CASHIER" } });
  const dest = await prisma.role.findFirstOrThrow({ where: { branchId: c, code: "CASHIER" } });
  const credentials = { username: "t6h.old", secret: "2356" };
  const person = await createUser(a(b), {
    ...credentials,
    displayName: "Nhân viên cũ",
    loginMethod: "PIN",
    roleId: source.id,
    ownDataOnly: false,
  });
  const session = await login(credentials);
  await prisma.userBranchRole.create({ data: { branchId: c, userId: person.id, roleId: dest.id } });
  expect(await findSession(session.token)).toBeNull();
  for (const branchId of [b, c])
    await expect(login({ ...credentials, branchId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await memberships(person.id)).toEqual([]);
  await expect(
    manageBranch({ ...a(b), userId: person.id }, { op: "copy", dest: c }, newId()),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await action(b, { op: "assign", userId: person.id, roleId: dest.id, dest: c });
  expect((await login(credentials)).session.branchId).toBe(c);
  expect(await prisma.userBranchRole.count({ where: { userId: person.id } })).toBe(1);
});

async function staffAccount(username: string) {
  const [original, destination] = await Promise.all(
    [b, c].map((branchId) =>
      prisma.role.findFirstOrThrow({ where: { branchId, code: "CASHIER" } }),
    ),
  );
  const user = await createUser(a(b), {
    username,
    displayName: "Thử điều chuyển",
    roleId: original.id,
    loginMethod: "PIN",
    secret: "4132",
    ownDataOnly: false,
  });
  const employee = await prisma.employee.create({
    data: { branchId: b, userId: user.id, name: user.displayName, title: "Thu ngân", joined: day },
  });
  const move = { op: "assign", dest: c, userId: user.id, roleId: destination.id };
  return { user, employee, original, destination, move };
}
it("Chuyển đi và quay lại phải duyệt thiết bị lần nữa, máy đã thu hồi thủ công vẫn bị chặn", async () => {
  const { user, employee, original, move } = await staffAccount("t6h.device");
  const person = { ...a(b), userId: user.id, userName: user.displayName, roleCode: "CASHIER" };
  const first = "d".repeat(64),
    revoked = "e".repeat(64);
  await prisma.clockDevice.createMany({
    data: [
      { branchId: b, employeeId: employee.id, fingerprint: first, state: "APPROVED" },
      { branchId: b, employeeId: employee.id, fingerprint: revoked, state: "REVOKED" },
    ],
  });
  await action(b, move);
  await expect(requestDevice(person, first)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await action(c, { ...move, dest: b, roleId: original.id });
  await expect(requestDevice(person, revoked)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await requestDevice(person, first)).toMatchObject({ pending: true });
  const device = await prisma.clockDevice.findUniqueOrThrow({
    where: { branchId_fingerprint: { branchId: b, fingerprint: first } },
  });
  expect(device.state).toBe("PENDING");
  await decideDevice(a(b), device.id, true);
  expect((await requestDevice(person, first)).pending).toBe(false);
});
it("Chốt lại một nơi cho nhân viên có ba phân công cũ, không can thiệp nơi ngoài quyền", async () => {
  const { user, move, destination } = await staffAccount("t6h.legacy");
  const third = (
    await action(b, {
      op: "create",
      code: "T6HOLD",
      name: "Cơ sở cũ",
      address: "15 Phố Thử",
      phone: "",
      taxCode: "",
    })
  ).id;
  const role = await prisma.role.findFirstOrThrow({ where: { branchId: third, code: "CASHIER" } });
  await prisma.userBranchRole.createMany({
    data: [
      { branchId: c, userId: user.id, roleId: destination.id },
      { branchId: third, userId: user.id, roleId: role.id },
    ],
  });
  const extra = await prisma.employee.create({
    data: {
      branchId: third,
      userId: user.id,
      name: user.displayName,
      title: "Thu ngân",
      joined: day,
    },
  });

  const snapshot = await branchDesk(a(b), day);
  const assignments = snapshot.report.staff.filter((p) => p.userId === user.id);
  expect(assignments).toHaveLength(3);
  expect(assignments.every((p) => p.multiAssigned)).toBe(true);
  expect(snapshot.report.totals.employees).toBe(
    new Set(snapshot.report.staff.map((p) => p.userId ?? p.id)).size,
  );
  await expect(openOrder(a(b), { type: "TAKEAWAY", staffId: user.id })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  const ownerRole = await prisma.role.findFirstOrThrow({
    where: { branchId: third, code: "OWNER" },
  });
  await prisma.userBranchRole.delete({
    where: { userId_branchId: { userId: u, branchId: third } },
  });
  await expect(action(b, move)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await prisma.userBranchRole.count({ where: { userId: user.id } })).toBe(3);
  await prisma.userBranchRole.create({
    data: { branchId: third, userId: u, roleId: ownerRole.id },
  });
  const shift = await prisma.workShift.create({
    data: { branchId: third, name: "Ca đang chờ", start: 480, end: 600, window: 5, breakMin: 0 },
  });
  const plan = await prisma.schedule.create({
    data: { branchId: third, shiftId: shift.id, employeeId: extra.id, day: "2098-01-01" },
  });
  await expect(action(b, move)).rejects.toMatchObject({ code: "RULE_VIOLATION" });
  expect(await prisma.employee.count({ where: { userId: user.id, leftOn: null } })).toBe(2);
  await prisma.schedule.delete({ where: { id: plan.id } });
  await action(b, move);
  expect(await memberships(user.id)).toEqual([expect.objectContaining({ id: c })]);
  expect(await prisma.employee.findMany({ where: { userId: user.id, leftOn: null } })).toEqual([
    expect.objectContaining({ branchId: c }),
  ]);
  expect((await login({ username: user.username, secret: "4132" })).session.branchId).toBe(c);
});
it("Khi có nhiều cơ sở, app chưa đăng nhập không được nhận danh sách nhân viên chi nhánh đầu tiên", async () => {
  const res = await loginList(
    request("/api/auth/users", { headers: { "x-client": "app" } }),
    noParams,
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ multiple: true, users: [] });
});

it("Admin của riêng một cơ sở không được sửa, khóa hoặc mở khóa tài khoản chung", async () => {
  const localRole = await prisma.role.findFirstOrThrow({ where: { branchId: b, code: "OWNER" } });
  const otherRole = await prisma.role.findFirstOrThrow({ where: { branchId: c, code: "OWNER" } });
  const data = {
    displayName: "Quản trị liên chi nhánh",
    username: "t6h.shared",
    secret: "3481",
    loginMethod: "PIN" as const,
    roleId: localRole.id,
    ownDataOnly: false,
  };
  const shared = await createUser(a(b), data);
  await prisma.userBranchRole.create({
    data: { userId: shared.id, branchId: c, roleId: otherRole.id },
  });
  const local = await createUser(a(b), {
    ...data,
    username: "t6h.local",
    displayName: "Quản trị một cơ sở",
  });
  const limited = { ...a(b), userId: local.id, userName: local.displayName };
  const change = { ...data, displayName: "Tên mới", secret: null };
  await expect(updateUser(limited, shared.id, change)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(setUserActive(limited, shared.id, false)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(unlockUser(limited, shared.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await prisma.user.findUniqueOrThrow({ where: { id: shared.id } })).toMatchObject({
    active: true,
    displayName: data.displayName,
  });
  await expect(updateUser(a(b), shared.id, change)).resolves.toMatchObject({
    displayName: change.displayName,
  });
});

it("POS vẫn mở được ở cơ sở có ca cũ thiếu giờ kết thúc và hiện lại ca khi đủ giờ", async () => {
  const local = await prisma.branch.create({ data: { code: "T6HCA", name: "Cơ sở bàn giao" } });
  const row = await prisma.shift.create({
    data: {
      branchId: local.id,
      code: "CA-CU",
      businessDay: day,
      dayIndex: 1,
      status: "CLOSED",
      openingCash: 0,
      openedBy: u,
    },
  });
  await expect(currentShift(local.id)).resolves.toEqual({ shift: null, last: null });
  const closedAt = new Date();
  await prisma.shift.update({ where: { id: row.id }, data: { closedAt, closedBy: u } });
  await expect(currentShift(local.id)).resolves.toMatchObject({
    shift: null,
    last: { closedAt: closedAt.toISOString() },
  });
});
