import { createUser } from "@/modules/users/users";
import { beforeAll, expect, it, vi } from "vitest";
import { newId } from "@/lib/id";
import { prisma } from "@/lib/db";
import { GET as readOrder } from "@/app/api/orders/[id]/route";
import { P } from "@/modules/auth/permissions";
import { createSession, hashToken, newToken } from "@/modules/auth/session";
import { accountInfo, cashMovement } from "@/modules/crm/accounts";
import { detail, saveSetup, setupSchema } from "@/modules/crm/profiles";
import { book, bookingSchema } from "@/modules/crm/reservations";
import { overview as crmReport } from "@/modules/crm/reports";
import { branchAction, manageBranch } from "@/modules/extensions/branches";
import { centralTotals } from "@/modules/extensions/hub";
import { setService, serviceAction, serviceInput, operate } from "@/modules/extensions/service";
import { signed } from "@/modules/guest/catalog";
import { resolveRequest, submit, submitRequest } from "@/modules/guest/requests";
import { execute } from "@/modules/inventory/commands";
import { financials, overview } from "@/modules/inventory/reports";
import { postSales } from "@/modules/inventory/sales";
import { commandSchema } from "@/modules/inventory/schemas";
import { dailyMessages } from "@/modules/messages/service";
import { addItems, openOrder } from "@/modules/orders/orders";
import { getOrder } from "@/modules/orders/queries";
import { createCustomer, setOrderCustomer } from "@/modules/payments/customers";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { collectPayment, voidPayment, type CollectInput } from "@/modules/payments/payments";
import { createRefund } from "@/modules/refunds/refunds";
import { today, dayRange, dayReport } from "@/modules/reports/sales";
import { addDays } from "@/modules/reports/shared";
import { staffCommand, updateStaff } from "@/modules/staff/service";
import { ensureOpenShift, ensureSeed, params, request, userId } from "./helpers";

let uid: string,
  branchId: string,
  dest: string,
  categoryId: string,
  productId: string,
  cash: string,
  tableId: string;
const actor = (id = branchId) => ({
  branchId: id,
  userId: uid,
  userName: "Minh",
  roleCode: "OWNER",
});
const command = (input: unknown, id = branchId) =>
  manageBranch(actor(id), branchAction.parse(input), newId());
const access = { admin: true, finance: true };
const stock = async (input: unknown) =>
  (await execute(actor(), commandSchema.parse(input), newId(), access)).id;
const pay = (id: string, amount: number, extra: Partial<CollectInput> = {}) =>
  collectPayment(
    actor(),
    id,
    null,
    { methodId: extra.crm ? undefined : cash, amount, print: false, openDrawer: false, ...extra },
    newId(),
  );
const sale = async (opts: { table?: boolean; customerId?: string; quantity?: number } = {}) => {
  const { id } = await openOrder(
    actor(),
    opts.table ? { tableIds: [tableId] } : { type: "TAKEAWAY" },
  );
  if (opts.customerId) await setOrderCustomer(actor(), id, null, opts.customerId);
  await addItems(actor(), id, null, [{ productId, quantity: opts.quantity ?? 1 }]);
  return id;
};
const customer = async (phone: string) =>
  (await createCustomer(actor(), { name: "Khách thử", phone })).id;
const view = (id: string) => getOrder(branchId, id);

beforeAll(async () => {
  const root = (await ensureSeed()).branch.id;
  uid = await userId("minh");
  const create = async (code: string) =>
    (
      await command(
        { op: "create", code, name: "Thử " + code, address: "22 Phố Thử", phone: "", taxCode: "" },
        root,
      )
    ).id;
  branchId = await create("POSQA1");
  dest = await create("POSQA2");
  await ensureOpenShift(actor());
  await ensureOpenShift(actor(dest));
  cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  const station = await prisma.station.create({ data: { branchId, name: "Bếp thử" } });
  categoryId = (
    await prisma.category.create({ data: { branchId, name: "Món thử", stationId: station.id } })
  ).id;
  productId = (
    await prisma.product.create({
      data: { branchId, categoryId, name: "Cơm", price: 100000, code: "QA1" },
    })
  ).id;
  const area = await prisma.area.create({ data: { branchId, name: "Khu thử" } });
  tableId = (
    await prisma.diningTable.create({ data: { branchId, areaId: area.id, name: "QA1", seats: 4 } })
  ).id;
});

it("QR gửi trước khi mở bàn hết hiệu lực khi đã qua một lượt khách", async () => {
  const policy = await prisma.guestPolicy.create({
    data: { branchId, enabled: true, operatorId: uid, hidden: [] },
  });
  const send = async () => {
    const token = newToken();
    await submitRequest(
      submit.parse({
        code: signed(policy, tableId),
        token,
        kind: "ORDER",
        lines: [{ productId, quantity: 1 }],
      }),
    );
    return prisma.qrOrderRequest.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
  };
  const old = await send();
  expect(old.orderId).toBeNull();
  const first = await sale({ table: true });
  await pay(first, 100000);
  const second = await sale({ table: true });
  const resolve = (id: string) => resolveRequest(actor(), { id, reasons: [null] });
  expect((await resolve(old.id)).status).toBe("EXPIRED");
  expect((await view(second)).totals.total).toBe(100000);
  expect(await prisma.kitchenTicket.count({ where: { orderId: second } })).toBe(0);
  expect((await resolve((await send()).id)).status).toBe("ACCEPTED");
  expect((await view(second)).totals.total).toBe(200000);
  await pay(second, 200000);
});

it("Chia đôi tiền mặt và chuyển khoản chỉ thu một lần mỗi phần, được thu lại khi hủy", async () => {
  const id = await sale();
  const bank = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "BANK")!;
  const first = { split: { index: 1, count: 2 } };
  const r = await Promise.allSettled([pay(id, 50000, first), pay(id, 50000, first)]);
  expect(r.filter((p) => p.status === "fulfilled")).toHaveLength(1);
  await expect(pay(id, 50000, { ...first, methodId: bank.id })).rejects.toThrow(/chia/);
  await expect(pay(id, 40000, { split: { index: 2, count: 2 } })).rejects.toThrow(/chia/);
  await expect(pay(id, 33000, { split: { index: 2, count: 3 } })).rejects.toThrow(/chia/);
  const o = await view(id);
  expect(o.totals.paidTotal).toBe(50000);
  await voidPayment(actor(), id, o.payments[0].id, null, "Đổi người trả", null);
  await pay(id, 50000, first);
  expect((await pay(id, 50000, { split: { index: 2, count: 2 } })).completed).toBe(true);
});

const buyer = {
  company: "Công ty mẫu",
  taxCode: "0312345678",
  email: "mau@example.invalid",
  address: "12 Lê Lợi",
  buyerName: "An",
};
it("Mở lại đơn sau lần thu đầu vẫn đọc được nháp và đưa vào hóa đơn khi thu nốt", async () => {
  const id = await sale();
  await pay(id, 20000, { buyer });
  await pay(id, 20000, { buyer });
  expect(await prisma.guestForm.count({ where: { orderId: id, status: "DRAFT" } })).toBe(1);
  const { token } = await createSession({ branchId, userId: uid, hours: 1 });
  const response = await readOrder(request("/api/orders/" + id, { token }), params({ id }));
  expect((await response.json()).order.buyerDraft).toEqual(buyer);

  const role = await prisma.role.findFirstOrThrow({ where: { branchId, code: "WAITER" } });
  // Mỗi nhân viên chỉ có một cơ sở. Tạo phục vụ riêng cho đơn của POSQA1.
  const { id: waiter } = await createUser(actor(), {
    username: "posqa.waiter",
    displayName: "Phục vụ thử",
    roleId: role.id,
    loginMethod: "PIN",
    secret: "3467",
    ownDataOnly: false,
  });
  const staff = await createSession({ branchId, userId: waiter, hours: 1, client: "app" });
  const staffOrder = await readOrder(
    request("/api/orders/" + id, { token: staff.token }),
    params({ id }),
  );
  expect(staffOrder.status).toBe(200);
  expect((await staffOrder.json()).order.buyerDraft).toBeNull();
  expect(await prisma.eInvoice.count({ where: { orderId: id } })).toBe(0);
  await pay(id, 60000, { buyer: null });
  expect(await prisma.eInvoice.findUnique({ where: { orderId: id } })).toMatchObject({
    buyerCompany: buyer.company,
    buyerTaxCode: buyer.taxCode,
    buyerEmail: buyer.email,
    buyerAddress: buyer.address,
    buyerName: buyer.buyerName,
  });
  expect(await prisma.guestForm.count({ where: { orderId: id, status: "DRAFT" } })).toBe(0);
});

it("Sửa, bỏ nháp tại quầy và hủy khoản thu cuối không để sót người mua", async () => {
  for (const action of ["edit", "clear", "void"]) {
    const id = await sale();
    const first = await pay(id, 40000, { buyer });
    if (action === "void") await voidPayment(actor(), id, first.paymentId, null, "Thu sai", null);
    else
      await pay(
        id,
        10000,
        action === "clear"
          ? { clearBuyerDraft: true }
          : { buyer: { ...buyer, company: "Tên mới" } },
      );
    await pay(id, action === "void" ? 100000 : 50000);
    const invoice = await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: id } });
    expect(invoice.buyerCompany).toBe(action === "edit" ? "Tên mới" : null);
  }
});

it("Phiếu QR chỉ được dùng nếu thu ngân không giữ thông tin người mua tại quầy", async () => {
  for (const clearBuyerDraft of [false, true]) {
    const id = await sale();
    const form = await prisma.guestForm.create({
      data: {
        branchId,
        kind: "INVOICE",
        status: "SUBMITTED",
        orderId: id,
        tokenHash: hashToken(newToken()),
        payload: { ...buyer, company: "Khách nhập" },
        expiresAt: new Date(Date.now() + 600000),
        usedAt: new Date(),
      },
    });
    await pay(id, 40000, { buyer });
    await pay(id, 60000, { clearBuyerDraft });
    const invoice = await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: id } });
    expect(invoice.buyerCompany).toBe(clearBuyerDraft ? "Khách nhập" : buyer.company);
    expect((await prisma.guestForm.findUniqueOrThrow({ where: { id: form.id } })).status).toBe(
      clearBuyerDraft ? "APPLIED" : "EXPIRED",
    );
  }
});

it("Hóa đơn qua giờ cắt ngày vào đúng kỳ tại quán, trung tâm, bảng lương và tin cuối ngày", async () => {
  const now = await today(dest),
    prior = addDays(now, -1);
  const { start } = await dayRange(dest, now);
  const a = actor(dest);
  const category = await prisma.category.create({ data: { branchId: dest, name: "Qua ngày" } });
  const product = await prisma.product.create({
    data: { branchId: dest, categoryId: category.id, code: "QA2", price: 100000, name: "Món thử" },
  });
  const methodId = (await ensurePaymentMethods(dest)).find((m) => m.kind === "CASH")!.id;
  const { id } = await openOrder(a, { type: "TAKEAWAY" });
  await prisma.order.update({
    where: { id },
    data: { businessDay: prior, openedAt: new Date(+start - 600000) },
  });
  await addItems(a, id, null, [{ productId: product.id, quantity: 1 }]);
  const sync = (day: string) =>
    command({ op: "hub", enabled: true, hold: false, from: day, to: day }, dest);
  await sync(prior);
  await collectPayment(a, id, null, { methodId, amount: 100000, print: false, openDrawer: false });
  await sync(now);
  await sync(prior);
  const staff = async (d: unknown) =>
    (
      await updateStaff(a, staffCommand.parse(d), newId(), {
        [P.SYSTEM]: "ALL",
        [P.PAYROLL]: "ALL",
      })
    ).id;
  const employeeId = await staff({
    op: "employee",
    name: "Thử",
    title: "Thu ngân",
    userId: uid,
    joined: prior,
  });
  await staff({
    op: "contract",
    employeeId,
    effective: prior,
    basis: "FIXED",
    rate: 1000000,
    bonusBp: 1000,
  });
  await prisma.messageTemplate.create({
    data: {
      branchId: dest,
      event: "DAY",
      channel: "EMAIL",
      enabled: true,
      destination: "owner@example.invalid",
      body: "{đơn} đơn {tiền}",
    },
  });
  for (const day of [prior, now]) {
    const expected = day === now ? 100000 : 0;
    expect((await dayReport(dest, day)).netRevenue).toBe(expected);
    expect((await centralTotals([dest], day))[0].net).toBe(expected);
    const period = await staff({ op: "period", start: day, end: day });
    await staff({ op: "estimate", id: period });
    const { summary } = await prisma.payrollItem.findFirstOrThrow({
      where: { payrollId: period, employeeId },
    });
    expect(summary).toMatchObject({ sales: expected, bonus: expected / 10 });
    await dailyMessages(dest, addDays(day, 1));
    expect(
      await prisma.messageLog.count({
        where: { branchId: dest, event: "DAY", body: day === now ? "1 đơn 100.000đ" : "0 đơn 0đ" },
      }),
    ).toBe(1);
  }
});

it("Tiền cọc chỉ vào lãi lỗ đúng phần giữ lại theo ngày hủy, không nhân đôi tiền đã nhận", async () => {
  const accountId = await stock({
    op: "account",
    kind: "CASH",
    name: "Quỹ cọc",
    opening: 0,
    auto: true,
  });
  const customerId = await customer("0981002001");
  const booking = (data: unknown) => book(actor(), bookingSchema.parse(data), newId());
  const snapshot = async () => {
    const day = await today(branchId);
    const data = await overview(branchId, access, { from: day, to: day });
    const { revenue, profit, keptDeposits } = await financials(branchId, data);
    const cash = data.entries
      .filter((e) => e.accountId === accountId)
      .reduce((s, e) => s + e.amount, 0);
    return { revenue, profit, keptDeposits, cash };
  };
  const initial = (await crmReport(branchId)).stats.kept;
  for (const [method, keep] of [
    ["CASH", 10000],
    ["BANK", 50000],
    ["CASH", 0],
  ] as const) {
    const before = await snapshot();
    const { id } = await booking({
      action: "book",
      customerId,
      tableId,
      startAt: new Date(Date.now() + 3600000).toISOString(),
      duration: 90,
      guests: 2,
      deposit: 50000,
      method,
    });
    expect((await snapshot()).profit).toBe(before.profit);
    await booking({ action: "cancel", id, keep, reason: "Khách đổi lịch" });
    const after = await snapshot();
    expect(after.profit - before.profit).toBe(keep);
    expect(after.revenue - before.revenue).toBe(keep);
    expect(after.keptDeposits - before.keptDeposits).toBe(keep);
    expect(after.cash - before.cash).toBe(method === "CASH" ? keep : 0);
  }
  expect((await crmReport(branchId)).stats.kept - initial).toBe(60000);
});

it("Chặn chuyển hết lượng nguyên liệu của đơn đã thanh toán còn chờ xuất kho", async () => {
  await stock({ op: "policy", enabled: true, allowNegative: false });
  try {
    const id = await stock({
      op: "ingredient",
      kind: "RAW",
      name: "Gạo",
      code: "GAO",
      groupName: "Thử",
      unit: "kg",
      costMode: "AVERAGE",
      unitCost: 10000,
    });
    await stock({ op: "count", lines: [{ ingredientId: id, actual: 1000 }] });
    await stock({
      op: "recipes",
      recipes: [
        { targetId: productId, target: "PRODUCT", lines: [{ ingredientId: id, qtyMilli: 1000 }] },
      ],
    });
    const orderId = await sale();
    await pay(orderId, 100000);
    expect(await prisma.stockEvent.count({ where: { branchId, orderId, postedAt: null } })).toBe(1);
    await expect(command({ op: "send", dest, items: [{ id, qty: 1000 }] })).rejects.toThrow(
      /Không đủ tồn kho/,
    );
    await postSales(branchId);
    const totals = await prisma.stockMovement.aggregate({
      where: { ingredientId: id },
      _sum: { qtyMilli: true },
    });
    expect(Number(totals._sum.qtyMilli)).toBe(0);
    expect(await prisma.stockTransfer.count({ where: { branchId } })).toBe(0);
  } finally {
    await stock({ op: "policy", enabled: false, allowNegative: false });
  }
});

it("Dừng dịch vụ tính giờ thêm sau khi thu một phần, tính lại và thu nốt", async () => {
  const config = { kind: "TIMED", hourly: 60000 };
  const service = await setService(
    actor(),
    serviceInput.parse({ categoryId, name: "Tính giờ", price: 0, config }),
    newId(),
  );
  const orderId = await sale();
  await pay(orderId, 50000);
  const { itemIds } = await addItems(actor(), orderId, null, [
    { productId: service.id, quantity: 1 },
  ]);
  await expect(pay(orderId, 50000)).rejects.toThrow(/Dừng tính giờ/);
  const later = new Date(Date.now() + 60000);
  const stop = (op: string) =>
    operate(
      actor(),
      serviceAction.parse({ op, orderId, itemId: itemIds[0] }),
      newId(),
      { [P.PAYMENT]: "ALL", [P.ORDER]: "ALL" },
      later,
    );
  await stop("stopAll");
  expect((await view(orderId)).totals).toMatchObject({ total: 115000, paidTotal: 50000 });
  await expect(stop("resume")).rejects.toThrow(/đã thu tiền/);
  expect((await pay(orderId, 65000)).completed).toBe(true);
});

it("Cả hai hồ sơ và màn thu tiền đều thấy số dư thẻ sau lần nạp ở chi nhánh khác", async ({
  onTestFinished,
}) => {
  vi.stubEnv("POS_PREPAID_CARD_ENABLED", "true");
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const phone = "0981002002",
    cid = await customer(phone);
  const code = "QCARD";
  await cashMovement(actor(), { kind: "SELL", customerId: cid, code, amount: 120000 }, newId());
  await command({ op: "share", dest, phone });
  const other = await prisma.customer.findFirstOrThrow({ where: { branchId: dest, phone } });
  await cashMovement(
    actor(dest),
    { kind: "TOPUP", customerId: other.id, code, amount: 50000 },
    newId(),
  );
  const check = async (balance: number) => {
    for (const [b, c] of [
      [branchId, cid],
      [dest, other.id],
    ]) {
      const info = await detail(b, c);
      expect(info.customer.prepaid).toBe(balance);
      expect(info.cards).toEqual((await accountInfo(b, c)).cards);
      expect(info.cards).toMatchObject([{ code, balance }]);
      expect(info.prepaid.every((m) => m.branchId === b)).toBe(true);
    }
  };
  await check(170000);
  const cardId = (await accountInfo(branchId, cid)).cards[0].id;
  await pay(await sale({ customerId: cid }), 100000, { crm: { kind: "PREPAID", cardId } });
  await check(70000);
});

it("Hoàn đơn khi đã tiêu điểm giữ số khả dụng không âm và thu hồi dần qua ví liên kết", async () => {
  const phone = "0981002003",
    customerId = await customer(phone);
  await command({ op: "share", dest, phone });
  const other = await prisma.customer.findFirstOrThrow({ where: { branchId: dest, phone } });
  await saveSetup(
    actor(),
    setupSchema.parse({ action: "policy", data: { enabled: true, minPoints: 1 } }),
  );
  const check = async (points: number, pointsToRecover: number) => {
    for (const [b, c] of [
      [branchId, customerId],
      [dest, other.id],
    ])
      expect(await accountInfo(b, c)).toMatchObject({ points, pointsToRecover });
  };
  const original = await sale({ customerId, quantity: 2 });
  await pay(original, 200000);
  await check(20, 0);
  const next = await sale({ customerId });
  await pay(next, 20000, { crm: { kind: "POINTS" } });
  await pay(next, 80000);
  await check(0, 0);
  const item = (await view(original)).items[0];
  const refund = () =>
    createRefund(actor(), null, {
      orderId: original,
      lines: [{ id: item.id, quantity: 1 }],
      methodId: cash,
      reason: "Trả món",
      print: false,
    });
  await refund();
  await check(0, 10);
  await refund();
  await check(0, 20);
  const third = await sale({ customerId });
  await expect(pay(third, 1000, { crm: { kind: "POINTS" } })).rejects.toThrow(/Không đủ điểm/);
  await pay(third, 100000);
  await check(0, 10);
  await pay(await sale({ customerId, quantity: 2 }), 200000);
  await check(10, 0);
});
