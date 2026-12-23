import { beforeAll, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ALL_BRANCHES, BRANCH_HEADER } from "@/lib/branch-scope";
import { SESSION_COOKIE, createSession } from "@/modules/auth/session";
import { branchAction, manageBranch } from "@/modules/extensions/branches";
import { campaigns, campaignsOf, overview } from "@/modules/crm/reports";
import { schedule } from "@/modules/crm/reservations";
import { roster, salaries } from "@/modules/staff/service";
import { payTotals } from "@/components/staff/pay-labels";
import { P } from "@/modules/auth/permissions";
import { GET as customerFile, POST as importFile } from "@/app/api/admin/crm/excel/route";
import { POST as crm } from "@/app/api/admin/crm/route";
import { GET as findCustomers, POST as addCustomer } from "@/app/api/customers/route";
import { POST as reserve } from "@/app/api/reservations/route";
import { POST as staff } from "@/app/api/admin/staff/route";
import { ensureSeed, noParams, request } from "./helpers";

// Khách hàng và nhân viên ở trang Quản lý xem gộp mọi chi nhánh (quyết định 146): khách, khuyến mại, đặt bàn là
// một bảng chung, thao tác trên dòng nào ghi vào chi nhánh của dòng đó; lịch làm, chấm công, bảng lương thì mỗi
// chi nhánh một khối, riêng bảng lương có thêm dòng tổng.

let home: string, lake: string, stranger: string, owner: string, token: string;
const today = new Date().toISOString().slice(0, 10);

/** Lệnh của chủ quán; `at` là chi nhánh của dòng đang thao tác, "all" là trang đang xem tất cả. */
async function send<T = Record<string, unknown>>(
  handler: (req: Request, ctx: typeof noParams) => Promise<Response>,
  url: string,
  at: string,
  body?: unknown,
) {
  const res = await handler(
    request(url, {
      token,
      body,
      headers: { [BRANCH_HEADER]: at, "idempotency-key": newId() },
    }),
    noParams,
  );
  const data = (await res.json()) as T & { error?: { message: string } };
  return { status: res.status, data, message: data.error?.message ?? "" };
}
const crmAt = (at: string, body: unknown, op = "") =>
  send<{ id: string }>(crm, "/api/admin/crm" + op, at, body);
const staffAt = (at: string, body: unknown) =>
  send<{ id: string }>(staff, "/api/admin/staff", at, body);
const customer = (at: string, name: string, phone: string) =>
  crmAt(at, { action: "customer", data: { name, phone } });
const phones = (rows: { phone: string }[]) =>
  rows
    .map((c) => c.phone)
    .filter((p) => p.startsWith("09330000"))
    .sort();

async function sheet(at: string) {
  const res = await customerFile(
    request("/api/admin/crm/excel", { token, headers: { [BRANCH_HEADER]: at } }),
    noParams,
  );
  expect(res.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const rows: string[] = [];
  wb.worksheets[0].eachRow((r) => {
    if (r.getCell(2).text.startsWith("09330000"))
      rows.push(r.getCell(1).text + " · " + r.getCell(15).text);
  });
  return rows.sort();
}

beforeAll(async () => {
  // Một chủ quán riêng với hai chi nhánh riêng của bài này. Không ghi gì vào chi nhánh mẫu: khuyến mại, kỳ
  // lương, khách tạo ở đây mà nằm ở chi nhánh mẫu thì làm lệch tiền và lịch của các bài chạy sau.
  const seed = (await ensureSeed()).branch.id;
  const user = await prisma.user.create({
    data: { username: "chu.khach.nv", displayName: "Chủ khách nhân viên" },
  });
  owner = user.id;
  const role = await prisma.role.findFirstOrThrow({ where: { branchId: seed, code: "OWNER" } });
  // Mở chi nhánh cần đang là chủ một nơi: mượn quyền ở chi nhánh mẫu rồi trả lại ngay
  const lent = { userId: owner, branchId: seed };
  await prisma.userBranchRole.create({ data: { ...lent, roleId: role.id } });
  const open = async (code: string, name: string) =>
    (
      await manageBranch(
        { branchId: seed, userId: owner, userName: user.displayName },
        branchAction.parse({
          op: "create",
          code,
          name,
          address: "12 Phố Thử",
          phone: "",
          taxCode: "",
        }),
        newId(),
      )
    ).id;
  home = await open("KNVA", "Chi nhánh Phố Cổ");
  lake = await open("KNVB", "Chi nhánh Hồ Tây");
  await prisma.userBranchRole.delete({ where: { userId_branchId: lent } });
  token = (await createSession({ userId: owner, branchId: home, hours: 1 })).token;
  for (const [branchId, name] of [
    [home, "Phở bò"],
    [lake, "Bún chả"],
  ]) {
    const cat = await prisma.category.create({ data: { branchId, name: "Món nước" } });
    await prisma.product.create({
      data: { branchId, categoryId: cat.id, code: "KNV01", name, price: 50_000 },
    });
  }
  // Quán của người khác nằm chung máy chủ
  stranger = (await prisma.branch.create({ data: { code: "KNVX", name: "Quán khác" } })).id;
  await prisma.customer.create({
    data: { branchId: stranger, name: "Khách quán khác", phone: "0933000099", createdBy: owner },
  });
});

it("Khách hàng: xem tất cả là khách của các chi nhánh mình làm chủ cộng lại, thêm ở đâu nằm ở đó", async () => {
  expect((await customer(home, "Khách nhà", "0933000001")).status).toBe(200);
  expect((await customer(lake, "Khách hồ", "0933000002")).status).toBe(200);
  const rows = await prisma.customer.findMany({
    where: { phone: { in: ["0933000001", "0933000002"] } },
    select: { phone: true, branchId: true },
  });
  expect(rows).toContainEqual({ phone: "0933000001", branchId: home });
  expect(rows).toContainEqual({ phone: "0933000002", branchId: lake });

  const [one, two, all] = await Promise.all([
    overview(home),
    overview(lake),
    overview(home, [lake]),
  ]);
  expect(phones(one.customers)).toEqual(["0933000001"]);
  expect(phones(two.customers)).toEqual(["0933000002"]);
  expect(all.customers.map((c) => c.id).sort()).toEqual(
    [...one.customers, ...two.customers].map((c) => c.id).sort(),
  );
  expect(all.customers.find((c) => c.phone === "0933000002")?.branchId).toBe(lake);
  for (const key of ["sales", "debt", "points", "issued", "spent", "kept", "newCount"] as const)
    expect(all.stats[key]).toBe(one.stats[key] + two.stats[key]);

  // Tệp Excel theo đúng phạm vi đang xem, có cột chi nhánh; quán không phải của mình thì không bao giờ lẫn vào
  expect(await sheet(lake)).toEqual(["Khách hồ · Chi nhánh Hồ Tây"]);
  expect(await sheet(ALL_BRANCHES)).toEqual([
    "Khách hồ · Chi nhánh Hồ Tây",
    "Khách nhà · Chi nhánh Phố Cổ",
  ]);
  const peek = await customerFile(
    request("/api/admin/crm/excel", { token, headers: { [BRANCH_HEADER]: stranger } }),
    noParams,
  );
  expect(peek.status).toBe(403);
});

it("Đang xem tất cả thì không ghi được: thêm khách, nhập Excel, đặt bàn, nhân viên đều phải chọn chi nhánh", async () => {
  const added = await customer(ALL_BRANCHES, "Không biết của ai", "0933000003");
  expect(added.status).toBe(400);
  expect(added.message).toContain("Chọn chi nhánh");
  const form = new FormData();
  form.append("file", new Blob(["x"]), "khach.xlsx");
  const imported = await importFile(
    new Request("http://localhost/api/admin/crm/excel", {
      method: "POST",
      headers: { cookie: `${SESSION_COOKIE}=${token}`, [BRANCH_HEADER]: ALL_BRANCHES },
      body: form,
    }),
    noParams,
  );
  expect(imported.status).toBe(400);
  const booked = await send(reserve, "/api/reservations", ALL_BRANCHES, { action: "book" });
  expect(booked.status).toBe(400);
  expect(booked.message).toContain("Chọn chi nhánh");
  const hired = await staffAt(ALL_BRANCHES, {
    op: "employee",
    name: "Không biết của ai",
    title: "Bếp",
    userId: null,
    joined: today,
  });
  expect(hired.status).toBe(400);
  expect(await prisma.customer.count({ where: { phone: "0933000003" } })).toBe(0);
  expect(await prisma.employee.count({ where: { name: "Không biết của ai" } })).toBe(0);
  // Trang Quản lý quên ghi chi nhánh cũng bị từ chối chứ không ghi vào nơi đăng nhập
  const forgot = await crm(
    request("/api/admin/crm", {
      token,
      body: { action: "customer", data: { name: "Quên chi nhánh", phone: "0933000004" } },
      headers: { referer: "http://localhost/quan-ly/khach-hang" },
    }),
    noParams,
  );
  expect(forgot.status).toBe(400);
  expect(await prisma.customer.count({ where: { phone: "0933000004" } })).toBe(0);
});

it("Sửa hồ sơ, điều chỉnh điểm ghi vào chi nhánh của khách; gửi nhầm chi nhánh thì không tìm thấy khách", async () => {
  const guest = await prisma.customer.findFirstOrThrow({ where: { phone: "0933000002" } });
  const points = { kind: "POINTS", customerId: guest.id, amount: 40, reason: "Tặng điểm" };
  expect((await crmAt(lake, points, "?op=adjust")).status).toBe(200);
  expect(
    await prisma.pointTransaction.findFirstOrThrow({ where: { customerId: guest.id } }),
  ).toMatchObject({ branchId: lake, amount: 40 });
  expect((await crmAt(home, points, "?op=adjust")).status).toBe(404);
  const edit = {
    action: "customer",
    id: guest.id,
    data: { name: "Khách hồ mới", phone: guest.phone },
  };
  expect((await crmAt(home, edit)).status).toBe(404);
  expect((await crmAt(lake, edit)).status).toBe(200);
  expect(await prisma.customer.findUniqueOrThrow({ where: { id: guest.id } })).toMatchObject({
    name: "Khách hồ mới",
    branchId: lake,
  });
  // Nhóm khách cũng thuộc về chi nhánh được chọn lúc tạo
  expect(
    (await crmAt(lake, { action: "group", data: { name: "Khách quen hồ", conditions: null } }))
      .status,
  ).toBe(200);
  const all = await overview(home, [lake]);
  expect(all.groups.find((g) => g.name === "Khách quen hồ")?.branchId).toBe(lake);
  expect((await overview(home)).groups.map((g) => g.name)).not.toContain("Khách quen hồ");
  expect(all.customers.find((c) => c.id === guest.id)?.points).toBe(40);
});

it("Khuyến mại: một bảng của mọi chi nhánh, số cộng lại, dừng chương trình nào thì dừng ở chi nhánh đó", async () => {
  const promo = (name: string) => ({
    action: "promo",
    data: { name, rule: { kind: "ORDER", value: 10 } },
  });
  const a = await crmAt(home, promo("Giảm 10 nhà"), "?op=program");
  const b = await crmAt(lake, promo("Giảm 10 hồ"), "?op=program");
  expect([a.status, b.status]).toEqual([200, 200]);
  const [one, two, all] = await Promise.all([
    campaigns(home),
    campaigns(lake),
    campaignsOf([home, lake]),
  ]);
  expect(all.programs.map((p) => p.id).sort()).toEqual(
    [...one.programs, ...two.programs].map((p) => p.id).sort(),
  );
  const mine = all.programs.find((p) => p.name === "Giảm 10 hồ")!;
  expect(mine.branchId).toBe(lake);
  expect(all.programs.find((p) => p.name === "Giảm 10 nhà")?.branchId).toBe(home);
  for (const key of ["count", "saved", "revenue"] as const)
    expect(all.stats[key]).toBe(one.stats[key] + two.stats[key]);
  // Món, nhóm món đi kèm chi nhánh để lúc tạo chỉ chọn được thứ của nơi đó
  expect(all.products.map((p) => [p.name, p.branchId]).sort()).toEqual([
    ["Bún chả", lake],
    ["Phở bò", home],
  ]);
  expect(new Set(all.products.filter((p) => p.branchId === home).map((p) => p.id))).toEqual(
    new Set(one.products.map((p) => p.id)),
  );

  const stop = { action: "toggle", id: mine.id, active: false };
  expect((await crmAt(home, stop, "?op=program")).status).toBe(404);
  expect((await prisma.promotion.findUniqueOrThrow({ where: { id: mine.id } })).active).toBe(true);
  expect((await crmAt(lake, stop, "?op=program")).status).toBe(200);
  expect(await prisma.promotion.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({
    active: false,
    branchId: lake,
  });
  const after = await campaignsOf([home, lake]);
  expect(after.programs.find((p) => p.id === mine.id)?.status).toBe("Đã dừng");
  expect(after.programs.find((p) => p.name === "Giảm 10 nhà")?.status).toBe("Đang chạy");
});

it("Đặt bàn: một lịch chung ghi rõ chi nhánh; tìm khách, đặt, đổi bàn đều theo chi nhánh của phiếu", async () => {
  const table = async (branchId: string, name: string) => {
    const area = await prisma.area.create({ data: { branchId, name: "Khu " + name } });
    return (await prisma.diningTable.create({ data: { branchId, areaId: area.id, name } })).id;
  };
  const [homeTable, lakeTable] = [await table(home, "Nhà 1"), await table(lake, "Hồ 1")];
  // Ô tìm khách trong hộp thoại đặt bàn gửi kèm chi nhánh vừa chọn
  const found = async (at: string) => {
    const res = await findCustomers(
      request("/api/customers?q=09330000", { token, headers: { [BRANCH_HEADER]: at } }),
      noParams,
    );
    return phones(((await res.json()) as { customers: { phone: string }[] }).customers);
  };
  expect(await found(lake)).toEqual(["0933000002"]);
  expect(await found(home)).toEqual(["0933000001"]);
  const walkIn = await send<{ customer: { id: string } }>(addCustomer, "/api/customers", lake, {
    name: "Khách mới hồ",
    phone: "0933000005",
  });
  expect(walkIn.status).toBe(200);
  expect(
    await prisma.customer.findUniqueOrThrow({ where: { id: walkIn.data.customer.id } }),
  ).toMatchObject({ branchId: lake });

  const slot = { startAt: new Date(Date.now() + 86400000).toISOString(), duration: 90 };
  const book = (at: string, customerId: string, tableId: string | null) =>
    send<{ id: string }>(reserve, "/api/reservations", at, {
      action: "book",
      customerId,
      guests: 4,
      tableId,
      ...slot,
    });
  const guest = async (phone: string) =>
    (await prisma.customer.findFirstOrThrow({ where: { phone } })).id;
  const atLake = await book(lake, await guest("0933000002"), null);
  const atHome = await book(home, await guest("0933000001"), homeTable);
  expect([atLake.status, atHome.status]).toEqual([200, 200]);
  // Khách của chi nhánh này không đặt được ở chi nhánh kia
  expect((await book(home, await guest("0933000002"), null)).status).toBe(404);

  // Lịch đặt bàn xếp theo bàn nên mỗi lần chỉ xem một chi nhánh, không lẫn phiếu và bàn của nơi khác
  const [one, two] = await Promise.all([schedule(home), schedule(lake)]);
  expect(two.bookings.map((x) => x.id)).toEqual([atLake.data.id]);
  expect(one.bookings.map((x) => x.id)).toContain(atHome.data.id);
  expect(one.bookings.map((x) => x.id)).not.toContain(atLake.data.id);
  expect(two.tables.map((t) => t.id)).toContain(lakeTable);
  expect(one.tables.map((t) => t.id)).not.toContain(lakeTable);

  // Xếp bàn cho phiếu của Hồ Tây: bàn của chi nhánh khác bị từ chối, gửi nhầm chi nhánh thì không thấy phiếu
  const move = (at: string, tableId: string) =>
    send(reserve, "/api/reservations", at, {
      action: "move",
      id: atLake.data.id,
      tableId,
      ...slot,
    });
  expect((await move(lake, homeTable)).status).toBe(400);
  expect((await move(home, lakeTable)).status).not.toBe(200);
  expect((await move(lake, lakeTable)).status).toBe(200);
  expect(
    await prisma.reservation.findUniqueOrThrow({ where: { id: atLake.data.id } }),
  ).toMatchObject({ branchId: lake, tableId: lakeTable });
});

it("Nhân viên, lịch làm và bảng lương: mỗi chi nhánh một bộ, dòng tổng lương bằng các chi nhánh cộng lại", async () => {
  const pay = async (at: string, name: string, rate: number) => {
    const hired = await staffAt(at, {
      op: "employee",
      name,
      title: "Phục vụ",
      userId: null,
      joined: today,
    });
    expect(hired.status).toBe(200);
    const employeeId = hired.data.id;
    const terms = await staffAt(at, {
      op: "contract",
      employeeId,
      effective: today,
      basis: "FIXED",
      rate,
    });
    expect(terms.status).toBe(200);
    const period = await staffAt(at, { op: "period", start: today, end: today });
    expect((await staffAt(at, { op: "estimate", id: period.data.id })).status).toBe(200);
    return employeeId;
  };
  const [homeStaff, lakeStaff] = [
    await pay(home, "Nhân viên nhà", 3_000_000),
    await pay(lake, "Nhân viên hồ", 5_000_000),
  ];
  expect(await prisma.employee.findUniqueOrThrow({ where: { id: lakeStaff } })).toMatchObject({
    branchId: lake,
  });
  // Ca làm của chi nhánh này không xếp được cho nhân viên chi nhánh kia
  const shift = await staffAt(lake, {
    op: "shift",
    name: "Ca hồ",
    start: "08:00",
    end: "16:00",
    window: 30,
  });
  const assign = { op: "assign", day: today, shiftId: shift.data.id, weeks: 1 };
  expect((await staffAt(lake, { ...assign, employeeId: homeStaff })).status).toBe(400);
  expect((await staffAt(home, { ...assign, employeeId: homeStaff })).status).toBe(400);
  expect((await staffAt(lake, { ...assign, employeeId: lakeStaff })).status).toBe(200);
  const [one, two] = await Promise.all([roster(home, today, today), roster(lake, today, today)]);
  expect(two.staff.map((e) => e.id)).toEqual([lakeStaff]);
  expect(two.rows.map((r) => r.employeeId)).toEqual([lakeStaff]);
  expect(one.staff.map((e) => e.id)).toEqual([homeStaff]);
  expect(one.rows).toEqual([]);

  const grants = { [P.SYSTEM]: "ALL", [P.PAYROLL]: "ALL" } as const;
  const latest = async (branchId: string) =>
    (await salaries(branchId, grants)).periods[0]?.items ?? [];
  const [a, b] = [await latest(home), await latest(lake)];
  expect(b.map((i) => i.employeeId)).toEqual([lakeStaff]);
  const [sumA, sumB, total] = [payTotals(a), payTotals(b), payTotals([...a, ...b])];
  expect(sumB).toMatchObject({ gross: 5_000_000, unpaid: 5_000_000 });
  expect(sumA).toMatchObject({ gross: 3_000_000, unpaid: 3_000_000 });
  expect(total).toMatchObject({ gross: 8_000_000, unpaid: 8_000_000 });
  for (const key of ["gross", "advance", "unpaid", "bonus"] as const)
    expect(total[key]).toBe(sumA[key] + sumB[key]);
});
