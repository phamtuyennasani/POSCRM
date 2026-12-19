import { login } from "@/modules/auth/login";
import { findSession } from "@/modules/auth/session";
import { beforeAll, it, expect } from "vitest";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ensureSeed, userId } from "./helpers";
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
  const cashier = await userId("mai");
  expect((await memberships(cashier)).some((row) => row.id === c)).toBe(false);
  const role = await prisma.role.findFirstOrThrow({ where: { branchId: c, code: "WAITER" } });
  await action(b, { op: "assign", userId: cashier, roleId: role.id, dest: c });
  const access = await login({ branchCode: "T6H", username: "mai", secret: "1111" });
  expect(await findSession(access.token)).toMatchObject({ branchId: c, roleCode: "WAITER" });
  expect((await memberships(cashier)).find((m) => m.id === b)?.role).not.toBe(role.name);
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
it("T6H.4 Dùng chung điểm, thẻ, không chi quá số dư khi hai nơi đổi cùng lúc", async () => {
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
  expect((await accountInfo(c, other.id)).cards[0].balance).toBe(120000);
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
