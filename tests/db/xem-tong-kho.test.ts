import { afterAll, beforeAll, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ALL_BRANCHES, BRANCH_HEADER } from "@/lib/branch-scope";
import { findSession } from "@/modules/auth/session";
import { branchAction, manageBranch } from "@/modules/extensions/branches";
import { execute } from "@/modules/inventory/commands";
import { commandSchema } from "@/modules/inventory/schemas";
import { financials, mergeFinancials, mergeOverviews, overview } from "@/modules/inventory/reports";
import { GET, POST } from "@/app/api/admin/inventory/route";
import { ensureSeed, loginAs, noParams, request, userId } from "./helpers";

// Kho, quỹ, lãi lỗ xem gộp mọi chi nhánh (quyết định 140): tổng bằng tổng các nơi, dòng nào biết của nơi nào,
// lệnh ghi luôn vào đúng một chi nhánh. Số liệu nằm ở hai chi nhánh lập riêng cho bài này, không đụng tới
// chi nhánh chính mà các bài khác dùng chung.

const full = { admin: true, finance: true, export: true };
const api = "/api/admin/inventory";
const names = { west: "Cầu Giấy xem tổng", lake: "Hồ Tây xem tổng", stranger: "Quán người khác" };
const tables = ["ingredients", "vendors", "funds", "entries", "orders", "moves"] as const;
let home: string, west: string, lake: string, stranger: string, owner: string, token: string;
// Mỗi chi nhánh một bộ: quỹ, nhà cung cấp, nguyên liệu
const set: Record<string, { fund: string; vendor: string; beef: string }> = {};

const actor = (branchId: string) => ({
  branchId,
  userId: owner,
  userName: "Minh",
  roleCode: "OWNER",
});
const run = async (branchId: string, d: unknown) =>
  (await execute(actor(branchId), commandSchema.parse(d), newId(), full)).id;
const send = (branch: string, body: unknown) =>
  POST(
    request(api, { token, body, headers: { "idempotency-key": newId(), [BRANCH_HEADER]: branch } }),
    noParams,
  );
const read = (branch: string, query: string) =>
  GET(request(api + query, { token, headers: { [BRANCH_HEADER]: branch } }), noParams);
const part = async (branchId: string) => ({ branchId, data: await overview(branchId, full) });
const open = (code: string, name: string) =>
  manageBranch(
    actor(home),
    branchAction.parse({
      op: "create",
      code,
      name,
      address: "12 Thanh Niên",
      phone: "",
      taxCode: "",
    }),
    newId(),
    null,
  );

/** Một hóa đơn đã thu đủ, dựng thẳng vào cơ sở dữ liệu để có doanh thu trong kỳ. */
async function sell(branchId: string, code: string, dish: string, total: number) {
  const at = new Date();
  await prisma.order.create({
    data: {
      branchId,
      code,
      type: "TAKEAWAY",
      status: "COMPLETED",
      paymentStatus: "PAID",
      businessDay: at.toISOString().slice(0, 10),
      openedAt: at,
      completedAt: at,
      itemsTotal: total,
      total,
      paidTotal: total,
      items: {
        create: {
          name: dish,
          unit: "tô",
          unitPrice: total,
          quantity: 1,
          amount: total,
          status: "SERVED",
        },
      },
    },
  });
}

/** Sổ sách của một chi nhánh: quỹ 2 triệu, mua thịt bò trả ngay 100 nghìn, một phiếu chi tính vào lãi lỗ. */
async function books(branchId: string, kg: number, bill: number) {
  const fund = await run(branchId, {
    op: "account",
    kind: "CASH",
    name: "Két",
    opening: 2_000_000,
  });
  const vendor = await run(branchId, { op: "supplier", code: "XTNCC", name: "Chợ đầu mối" });
  const beef = await run(branchId, {
    op: "ingredient",
    kind: "RAW",
    code: "XTBO",
    name: "Thịt bò",
    groupName: "Thịt",
    unit: "kg",
    costMode: "AVERAGE",
    unitCost: 200_000,
  });
  await run(branchId, {
    op: "purchase",
    supplierId: vendor,
    paid: 100_000,
    accountId: fund,
    items: [{ ingredientId: beef, unit: "kg", quantity: kg * 1000, price: 200_000 }],
  });
  await run(branchId, {
    op: "cash",
    kind: "OUT",
    accountId: fund,
    amount: bill,
    category: "Tiền điện",
    includeInProfit: true,
  });
  set[branchId] = { fund, vendor, beef };
}

beforeAll(async () => {
  home = (await ensureSeed()).branch.id;
  owner = await userId("minh");
  token = await loginAs("minh", "chuquan123");
  west = (await open("XTK1", names.west)).id;
  lake = (await open("XTK2", names.lake)).id;
  // Quán của người khác: có đủ kho, quỹ, doanh thu nhưng chủ quán này không có vai trò nào ở đó
  stranger = (await prisma.branch.create({ data: { code: "XTLA", name: names.stranger } })).id;
  await books(west, 3, 300_000);
  await books(lake, 5, 120_000);
  await books(stranger, 9, 999_000);
  await sell(west, "XT-0001", "Phở bò", 400_000);
  await sell(lake, "XT-0001", "Phở bò", 250_000);
  await sell(lake, "XT-0002", "Bún chả", 90_000);
  await sell(stranger, "XT-0001", "Phở bò", 7_654_321);
});
// Các bài chạy sau không phải thấy thêm chi nhánh của bài này
afterAll(async () => {
  await prisma.branch.updateMany({
    where: { id: { in: [west, lake, stranger].filter(Boolean) } },
    data: { active: false },
  });
});

it("Sổ kho, quỹ xem gộp là các dòng của từng chi nhánh ghép lại, dòng nào cũng ghi chi nhánh", async () => {
  const parts = [await part(west), await part(lake)];
  const all = mergeOverviews(parts);
  expect(all.places.map((p) => p.branchId)).toEqual([west, lake]);
  for (const key of tables) {
    expect(all[key]).toHaveLength(parts[0].data[key].length + parts[1].data[key].length);
    for (const { branchId, data } of parts)
      expect(
        all[key]
          .filter((row) => row.branchId === branchId)
          .map((row) => row.id)
          .sort(),
      ).toEqual(data[key].map((row) => row.id).sort());
    // Quán của người khác không lọt vào
    expect(all[key].some((row) => row.branchId === stranger)).toBe(false);
  }
  expect(all.funds.map((f) => [f.branchId, f.id, f.balance])).toEqual([
    [west, set[west].fund, 2_000_000 - 100_000 - 300_000],
    [lake, set[lake].fund, 2_000_000 - 100_000 - 120_000],
  ]);
  // Mỗi phiếu thu chi vẫn trỏ về quỹ của đúng chi nhánh mình
  expect(all.entries).toHaveLength(6);
  for (const e of all.entries) expect(e.accountId).toBe(set[e.branchId].fund);
  // Tồn kho mỗi nơi một kho: cùng mã nguyên liệu vẫn là hai dòng, không cộng số lượng
  expect(all.ingredients.map((i) => [i.branchId, i.code, i.qty, i.value]).sort()).toEqual(
    [
      [west, "XTBO", 3000, 600_000],
      [lake, "XTBO", 5000, 1_000_000],
    ].sort(),
  );
  expect(all.vendors.map((v) => [v.branchId, v.debt]).sort()).toEqual(
    [
      [west, 500_000],
      [lake, 900_000],
    ].sort(),
  );
});

it("Thứ không cộng được giữ riêng từng nơi, một chi nhánh thì số liệu y như cũ", async () => {
  await run(lake, { op: "policy", enabled: true, allowNegative: false });
  const parts = [await part(west), await part(lake)];
  const all = mergeOverviews(parts);
  expect(all.places.map((p) => [p.branchId, p.enabled, p.access])).toEqual([
    [west, false, full],
    [lake, true, full],
  ]);
  expect(all.pending).toBe(parts[0].data.pending + parts[1].data.pending);
  expect(all.today).toBe([parts[0].data.today, parts[1].data.today].sort()[1]);
  // Thiếu quyền ở một nơi thì nút chung của cả trang không hiện, nơi còn lại vẫn giữ quyền của mình
  const none = { admin: false, finance: false, export: false };
  const limited = mergeOverviews([parts[0], { branchId: lake, data: await overview(lake, none) }]);
  expect(limited.access).toEqual(none);
  expect(limited.places.map((p) => p.access)).toEqual([full, none]);
  expect(limited.funds.map((f) => f.branchId)).toEqual([west]);
  const one = mergeOverviews([parts[1]]);
  const { data } = parts[1];
  for (const key of tables)
    expect(one[key]).toEqual(data[key].map((row) => ({ ...row, branchId: lake })));
  expect(one).toMatchObject({ today: data.today, from: data.from, to: data.to, access: full });
});

it("Lãi lỗ xem gộp bằng tổng lãi lỗ từng chi nhánh, món trùng tên gộp một dòng", async () => {
  const profit = async (branchId: string) => {
    const { data } = await part(branchId);
    return { branchId, data: await financials(branchId, data) };
  };
  const a = await profit(west),
    b = await profit(lake);
  expect(a.data).toMatchObject({ revenue: 400_000, expenses: 300_000, profit: 100_000 });
  expect(b.data).toMatchObject({ revenue: 340_000, expenses: 120_000, profit: 220_000 });
  const all = mergeFinancials([a, b]);
  expect(all).toMatchObject({ revenue: 740_000, expenses: 420_000, profit: 320_000 });
  // So bằng hiệu vì khoản không phát sinh của một nơi có thể là -0
  for (const key of ["revenue", "cogs", "expenses", "app", "waste", "profit", "missing"] as const)
    expect(all[key] - a.data[key] - b.data[key], key).toBe(0);
  expect(all.items.map((i) => [i.name, i.revenue, i.qty])).toEqual([
    ["Phở bò", 650_000, 2000],
    ["Bún chả", 90_000, 1000],
  ]);
  expect(all.other).toEqual([{ name: "Tiền điện", value: -420_000 }]);
  expect(all.channels.map((c) => [c.name, c.revenue, c.qty])).toEqual([["Mang về", 740_000, 3]]);
  // Một chi nhánh thì giữ nguyên kết quả của chi nhánh đó
  expect(mergeFinancials([b])).toEqual(b.data);
});

it("Tệp Excel lãi lỗ theo đúng phạm vi đang xem, không có quán của người khác", async () => {
  const day = (await part(lake)).data;
  const query = `?excel=profit&from=${day.from}&to=${day.to}`;
  const sheets = async (branch: string) => {
    const res = await read(branch, query);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const rows = (name: string) => {
      const out: string[][] = [];
      wb.getWorksheet(name)!.eachRow((r) => {
        out.push((r.values as unknown[]).slice(1).map(String));
      });
      return out;
    };
    return { result: rows("Kết quả"), dishes: rows("Món"), stock: rows("Xuất nhập tồn") };
  };
  // Xem tất cả: mọi chi nhánh chủ quán này làm chủ (các bài khác có thể đã lập thêm), mỗi nơi một cột
  const all = await sheets(ALL_BRANCHES);
  const [head] = all.result;
  expect(head[1]).toBe("Tất cả chi nhánh");
  expect(head).toContain(names.west);
  expect(head).toContain(names.lake);
  const line = (name: string) => all.result.find((r) => r[0] === name)!.map(Number);
  for (const name of ["Doanh thu bán hàng sau hoàn", "Tiền điện", "Lợi nhuận"]) {
    const [, total, ...each] = line(name);
    expect(total, name).toBe(each.reduce((s, v) => s + v, 0));
  }
  const at = (name: string, branch: string) => line(name)[head.indexOf(branch)];
  expect([at("Lợi nhuận", names.west), at("Lợi nhuận", names.lake)]).toEqual([100_000, 220_000]);
  expect([at("Tiền điện", names.west), at("Tiền điện", names.lake)]).toEqual([-300_000, -120_000]);
  expect(all.dishes[0]).toEqual(["Chi nhánh", "Tên", "Doanh thu", "Giá vốn", "Phí app", "Lãi"]);
  const mine = (rows: string[][]) => rows.filter((r) => Object.values(names).includes(r[0]));
  expect(mine(all.dishes).map((r) => r.slice(0, 3))).toEqual([
    [names.west, "Phở bò", "400000"],
    [names.lake, "Phở bò", "250000"],
    [names.lake, "Bún chả", "90000"],
  ]);
  expect(mine(all.stock).map((r) => [r[0], r[1], r[6]])).toEqual([
    [names.west, "Thịt bò", "3"],
    [names.lake, "Thịt bò", "5"],
  ]);
  expect(JSON.stringify(all)).not.toContain(names.stranger);
  expect(JSON.stringify(all)).not.toContain("7654321");
  // Lọc một chi nhánh thì tệp như trước: không có cột chi nhánh, chỉ số của nơi đó
  const one = await sheets(lake);
  expect(one.result[0][0]).toBe("Khoản mục");
  expect(one.result.find((r) => r[0] === "Lợi nhuận")).toEqual(["Lợi nhuận", "220000"]);
  expect(one.dishes).toEqual([
    ["Tên", "Doanh thu", "Giá vốn", "Phí app", "Lãi"],
    ["Phở bò", "250000", "0", "0", "250000"],
    ["Bún chả", "90000", "0", "0", "90000"],
  ]);
  expect((await read(stranger, query)).status).toBe(403);
});

it("Tệp mẫu nhập Excel là của một kho: xem gộp thì phải chọn chi nhánh", async () => {
  expect((await read(ALL_BRANCHES, "?excel=ingredient")).status).toBe(400);
  const res = await read(lake, "?excel=ingredient");
  expect(res.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const codes: string[] = [];
  wb.getWorksheet("Nguyên liệu")!.eachRow((r, n) => {
    if (n > 1) codes.push(r.getCell(1).text);
  });
  expect(codes).toEqual(["XTBO"]);
});

it("Lệnh ghi phải vào một chi nhánh cụ thể: gửi kèm tất cả chi nhánh thì bị từ chối", async () => {
  const account = { op: "account", kind: "BANK", name: "Quỹ ghi bừa", opening: 0 };
  const res = await send(ALL_BRANCHES, account);
  expect(res.status).toBe(400);
  expect((await res.json()).error.message).toBe("Chọn chi nhánh trước đã.");
  expect((await send(stranger, account)).status).toBe(403);
  expect(await prisma.cashAccount.count({ where: { name: account.name } })).toBe(0);
});

it("Lệnh từ một dòng của bảng gộp ghi vào chi nhánh của dòng đó", async () => {
  const paid = () =>
    prisma.cashEntry.findMany({
      where: { source: "PAY", supplierId: { in: [set[west].vendor, set[lake].vendor] } },
      select: { branchId: true, accountId: true, amount: true },
    });
  const pay = (branch: string) =>
    send(branch, {
      op: "pay",
      supplierId: set[lake].vendor,
      accountId: set[lake].fund,
      amount: 200_000,
    });
  // Dòng của Hồ Tây mà gửi kèm chi nhánh khác thì không tìm thấy, không ghi gì
  expect((await pay(west)).status).toBe(404);
  expect((await pay(home)).status).toBe(404);
  expect(await paid()).toEqual([]);
  expect((await pay(lake)).status).toBe(200);
  expect(await paid()).toEqual([{ branchId: lake, accountId: set[lake].fund, amount: -200_000 }]);
  const rename = (branch: string) =>
    send(branch, {
      op: "ingredient",
      id: set[lake].beef,
      kind: "RAW",
      code: "XTBO",
      name: "Thịt bò Hồ Tây",
      groupName: "Thịt",
      unit: "kg",
      costMode: "AVERAGE",
      unitCost: 200_000,
    });
  expect((await rename(west)).status).toBe(404);
  expect((await rename(lake)).status).toBe(200);
  const beef = await prisma.ingredient.findMany({
    where: { code: "XTBO" },
    select: { branchId: true, name: true },
  });
  expect(beef).toHaveLength(3);
  expect(beef).toContainEqual({ branchId: lake, name: "Thịt bò Hồ Tây" });
  expect(beef).toContainEqual({ branchId: west, name: "Thịt bò" });
  expect(beef).toContainEqual({ branchId: stranger, name: "Thịt bò" });
  // Xem gộp lại: công nợ và số dư của Hồ Tây đổi, nơi kia giữ nguyên, phiên đăng nhập vẫn ở chi nhánh chính
  const all = mergeOverviews([await part(west), await part(lake)]);
  expect(all.vendors.map((v) => [v.branchId, v.debt]).sort()).toEqual(
    [
      [west, 500_000],
      [lake, 700_000],
    ].sort(),
  );
  expect(all.funds.map((f) => [f.branchId, f.balance])).toEqual([
    [west, 1_600_000],
    [lake, 1_580_000],
  ]);
  expect((await findSession(token))?.branchId).toBe(home);
});
