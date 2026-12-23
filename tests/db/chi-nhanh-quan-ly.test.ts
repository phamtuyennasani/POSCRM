import { beforeAll, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ALL_BRANCHES, BRANCH_HEADER, openingView, type PageKind } from "@/lib/branch-scope";
import { manageBranchAs } from "@/modules/auth/managed-branch";
import { findSession } from "@/modules/auth/session";
import { overview } from "@/modules/crm/reports";
import {
  branchAction,
  branchDirectory,
  manageBranch,
  memberships,
  ownedBranches,
} from "@/modules/extensions/branches";
import { mainBranchId } from "@/modules/extensions/main-branch";
import { getSettings } from "@/modules/settings/settings";
import { unlockUser } from "@/modules/users/users";
import { GET as listBranches } from "@/app/api/branches/route";
import { GET as alerts } from "@/app/api/admin/alerts/route";
import { GET as anomaliesToday } from "@/app/api/reports/anomalies/today/route";
import { GET as customerFile } from "@/app/api/admin/crm/excel/route";
import { GET as listTables } from "@/app/api/admin/tables/route";
import { POST as saveArea } from "@/app/api/admin/tables/areas/route";
import { POST as branchCommand } from "@/app/api/admin/chi-nhanh/route";
import { ensureSeed, loginAs, noParams, request, userId } from "./helpers";

// Trang Quản lý xem gộp mọi chi nhánh, lọc từng nơi để thao tác; danh sách chi nhánh bật tắt được; khách hàng ghi
// rõ chi nhánh (6H.11 tới 6H.13, quyết định 146); chi nhánh chính là nơi trang Quản lý mở ra (6H.17, quyết định 151).

let home: string, lake: string, owner: string, token: string;
const actor = (branchId: string) => ({
  branchId,
  userId: owner,
  userName: "Minh",
  roleCode: "OWNER",
});
const run = (d: object, session: string | null = null) =>
  manageBranch(actor(home), branchAction.parse(d), newId(), session);
/** Yêu cầu của chủ quán; `at` là chi nhánh trang đang lọc, "all" là đang xem tất cả. */
const as = (at?: string, from?: string) => ({
  token,
  headers: {
    ...(at ? { [BRANCH_HEADER]: at } : {}),
    ...(from ? { referer: "http://localhost" + from } : {}),
  },
});
const place = { name: "Chi nhánh Hồ Tây", address: "12 Thanh Niên", phone: "", taxCode: "" };
const saveAt = (name: string, at?: string, from?: string) =>
  saveArea(request("/api/admin/tables/areas", { ...as(at, from), body: { name } }), noParams);

beforeAll(async () => {
  home = (await ensureSeed()).branch.id;
  owner = await userId("minh");
  token = await loginAs("minh", "chuquan123");
  lake = (await run({ op: "create", code: "CNQL", ...place })).id;
});

it("Lệnh từ trang Quản lý ghi vào đúng chi nhánh gửi kèm, phiên đăng nhập không đổi", async () => {
  expect((await saveAt("Sân thượng", lake)).status).toBe(200);
  expect((await saveAt("Tầng trệt", home)).status).toBe(200);
  const areas = await prisma.area.findMany({
    where: { name: { in: ["Sân thượng", "Tầng trệt"] } },
    select: { name: true, branchId: true },
  });
  expect(areas).toHaveLength(2);
  expect(areas).toContainEqual({ name: "Sân thượng", branchId: lake });
  expect(areas).toContainEqual({ name: "Tầng trệt", branchId: home });
  expect((await findSession(token))?.branchId).toBe(home);
  const seen = await (await listBranches(request("/api/branches", as(lake)), noParams)).json();
  expect(seen.active).toBe(home);
});

it("Xem tất cả: số liệu cộng mọi chi nhánh, còn lệnh ghi thì phải chọn một nơi", async () => {
  // Các bài khác cũng tạo chi nhánh cho chủ quán mẫu, nên chỉ kiểm hai nơi của bài này
  expect((await ownedBranches(owner)).map((b) => b.id)).toEqual(
    expect.arrayContaining([home, lake]),
  );
  const all = as(ALL_BRANCHES);
  expect((await alerts(request("/api/admin/alerts", all), noParams)).status).toBe(200);
  const count = await anomaliesToday(request("/api/reports/anomalies/today", all), noParams);
  expect(await count.json()).toEqual({ count: expect.any(Number) });
  // API chưa cộng được nhiều nơi thì báo rõ, không âm thầm trả số của một nơi
  const tables = await listTables(request("/api/admin/tables", all), noParams);
  expect(tables.status).toBe(400);
  const write = await saveAt("Không biết của ai", ALL_BRANCHES);
  expect(write.status).toBe(400);
  expect((await write.json()).error.message).toContain("Chọn chi nhánh");
  expect(await prisma.area.count({ where: { name: "Không biết của ai" } })).toBe(0);
});

it("Trang Quản lý quên ghi chi nhánh thì bị từ chối, màn bán hàng thì vẫn theo chi nhánh đăng nhập", async () => {
  const forgot = await saveAt("Quên chi nhánh", undefined, "/quan-ly/ban");
  expect(forgot.status).toBe(400);
  expect(await prisma.area.count({ where: { name: "Quên chi nhánh" } })).toBe(0);
  // Thu ngân, bếp, app phục vụ không gửi chi nhánh: luôn là nơi đăng nhập
  const pos = await listTables(request("/api/admin/tables", as(undefined, "/thu-ngan")), noParams);
  expect(pos.status).toBe(200);
  // Quán một chi nhánh thì không có gì để nhầm
  const others = (await ownedBranches(owner)).map((b) => b.id).filter((id) => id !== home);
  const turn = (active: boolean) =>
    prisma.branch.updateMany({ where: { id: { in: others } }, data: { active } });
  await turn(false);
  try {
    expect((await saveAt("Quán một nơi", undefined, "/quan-ly/ban")).status).toBe(200);
  } finally {
    await turn(true);
  }
  expect(await prisma.area.findFirst({ where: { name: "Quán một nơi" } })).toMatchObject({
    branchId: home,
  });
});

it("Chỉ xem được chi nhánh mình làm chủ; vai trò khác gửi kèm mã hay xem tất cả đều bị chặn", async () => {
  const stranger = await prisma.branch.create({ data: { code: "LAQL", name: "Quán khác" } });
  const area = { name: "Trộm" };
  const res = await saveArea(
    request("/api/admin/tables/areas", { ...as(stranger.id), body: area }),
    noParams,
  );
  expect(res.status).toBe(403);
  expect(await prisma.area.count({ where: area })).toBe(0);
  expect((await ownedBranches(owner)).map((b) => b.id)).not.toContain(stranger.id);
  const mai = await loginAs("mai", "1111");
  const cashier = (await findSession(mai))!;
  expect(await manageBranchAs(cashier, lake)).toBeNull();
  for (const at of [lake, ALL_BRANCHES]) {
    const peek = await listBranches(
      request("/api/branches", { token: mai, headers: { [BRANCH_HEADER]: at } }),
      noParams,
    );
    expect(peek.status).toBe(403);
  }
  // Không gửi gì thì thu ngân làm việc ở đúng chi nhánh mình đăng nhập
  const own = await listBranches(request("/api/branches", { token: mai }), noParams);
  expect((await own.json()).active).toBe(home);
  const minh = (await findSession(token))!;
  expect(await manageBranchAs(minh, stranger.id)).toBeNull();
  expect((await manageBranchAs(minh, lake))?.branchName).toBe(place.name);
});

it("Sửa chi nhánh đổi cả địa chỉ in trên hóa đơn, không đổi mã", async () => {
  await run({
    op: "update",
    target: lake,
    name: "Chi nhánh Quảng An",
    address: "5 Quảng An",
    phone: "0241112223",
    taxCode: "0312345678",
  });
  expect(await getSettings(lake)).toMatchObject({
    "store.address": "5 Quảng An",
    "store.phone": "0241112223",
    "store.taxCode": "0312345678",
  });
  const row = (await branchDirectory(owner)).find((b) => b.id === lake);
  expect(row).toMatchObject({
    code: "CNQL",
    name: "Chi nhánh Quảng An",
    address: "5 Quảng An",
    active: true,
    areas: 1,
    tables: 0,
  });
  const log = await prisma.auditLog.findFirstOrThrow({
    where: { action: "branch.update", entityId: lake },
  });
  expect(log.entityLabel).toBe("Chi nhánh Quảng An");
});

it("Tắt chi nhánh: chặn khi còn việc dở, tắt xong thì đăng xuất người ở đó, bật lại được", async () => {
  const off = { op: "active", target: lake, active: false };
  const shift = await prisma.shift.create({
    data: {
      branchId: lake,
      code: "CA-000001",
      businessDay: "2026-12-23",
      dayIndex: 1,
      openSlot: 1,
      openedBy: owner,
      openingCash: 0,
    },
  });
  await expect(run(off)).rejects.toMatchObject({
    message: expect.stringContaining("ca bán hàng chưa kết"),
  });
  await prisma.shift.update({
    where: { id: shift.id },
    data: { openSlot: null, status: "CLOSED", closedAt: new Date() },
  });
  const there = await prisma.session.create({
    data: {
      branchId: lake,
      userId: owner,
      tokenHash: newId(),
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  await run(off);
  expect((await memberships(owner)).map((b) => b.id)).not.toContain(lake);
  expect((await branchDirectory(owner)).find((b) => b.id === lake)?.active).toBe(false);
  const closed = await prisma.session.findUniqueOrThrow({ where: { id: there.id } });
  expect(closed.revokedAt).not.toBeNull();
  expect(await manageBranchAs((await findSession(token))!, lake)).toBeNull();
  // Có một chi nhánh đang tắt thì chủ quán vẫn sửa được tài khoản của chính mình
  await expect(
    unlockUser({ branchId: home, userId: owner, userName: "Minh" }, owner),
  ).resolves.toBeUndefined();
  await run({ ...off, active: true });
  expect((await memberships(owner)).map((b) => b.id)).toContain(lake);
});

it("Tắt đúng chi nhánh của phiên thì người tắt không bị đăng xuất, và luôn còn một nơi hoạt động", async () => {
  const other = await prisma.session.create({
    data: {
      branchId: lake,
      userId: owner,
      tokenHash: newId(),
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  await run({ op: "active", target: lake, active: false }, other.id);
  expect(await prisma.session.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({
    branchId: home,
    revokedAt: null,
  });
  // Các bài khác có thể đã tạo thêm chi nhánh, nên thử với một chủ quán chỉ có một nơi
  const solo = await prisma.user.create({
    data: { username: "chu.mot.noi", displayName: "Chủ một nơi" },
  });
  const role = await prisma.role.findFirstOrThrow({ where: { branchId: lake, code: "OWNER" } });
  await prisma.branch.update({ where: { id: lake }, data: { active: true } });
  await prisma.userBranchRole.create({
    data: { userId: solo.id, branchId: lake, roleId: role.id },
  });
  await expect(
    manageBranch(
      { ...actor(lake), userId: solo.id },
      branchAction.parse({ op: "active", target: lake, active: false }),
      newId(),
    ),
  ).rejects.toMatchObject({ message: expect.stringContaining("ít nhất một chi nhánh") });
  expect((await prisma.branch.findUniqueOrThrow({ where: { id: lake } })).active).toBe(true);
  await prisma.userBranchRole.deleteMany({ where: { userId: solo.id } });
});

it("Gửi lệnh bật tắt qua API bằng phiên của chủ quán", async () => {
  const send = (active: boolean) =>
    branchCommand(
      request("/api/admin/chi-nhanh", { ...as(), body: { op: "active", target: lake, active } }),
      noParams,
    );
  expect((await send(false)).status).toBe(200);
  expect((await findSession(token))?.branchId).toBe(home);
  expect((await send(true)).status).toBe(200);
});

it("Chi nhánh chính: lúc nào cũng có đúng một nơi, đổi được, không tắt được khi đang là chính", async () => {
  const mains = async () => (await branchDirectory(owner)).filter((b) => b.main).map((b) => b.id);
  const send = (body: object) =>
    branchCommand(request("/api/admin/chi-nhanh", { ...as(), body }), noParams);
  // Chưa ai tích thì là chi nhánh mở sớm nhất
  await prisma.setting.deleteMany({ where: { key: "branch.main" } });
  expect(await mainBranchId()).toBe(home);
  expect(await mains()).toEqual([home]);

  expect((await send({ op: "main", target: lake })).status).toBe(200);
  expect(await mains()).toEqual([lake]);
  expect(await mainBranchId()).toBe(lake);
  expect(await prisma.setting.count({ where: { key: "branch.main" } })).toBe(1);
  // Danh sách và bộ lọc xếp chi nhánh chính lên đầu
  expect((await ownedBranches(owner))[0].id).toBe(lake);
  expect((await branchDirectory(owner))[0]).toMatchObject({ id: lake, main: true });
  const log = await prisma.auditLog.findFirstOrThrow({
    where: { action: "branch.main", entityId: lake },
    orderBy: { createdAt: "desc" },
  });
  expect(log.userId).toBe(owner);

  const refused = await send({ op: "active", target: lake, active: false });
  expect(refused.status).toBe(422);
  expect((await refused.json()).error.message).toContain("Đây là chi nhánh chính");
  expect((await prisma.branch.findUniqueOrThrow({ where: { id: lake } })).active).toBe(true);

  // Đăng nhập không chọn chi nhánh thì vào chi nhánh chính
  const fresh = await loginAs("minh", "chuquan123");
  expect((await findSession(fresh))?.branchId).toBe(lake);

  // Hai người cùng đổi một lúc vẫn chỉ còn một nơi
  await Promise.all([run({ op: "main", target: home }), run({ op: "main", target: lake })]);
  expect(await mains()).toHaveLength(1);
  expect(await prisma.setting.count({ where: { key: "branch.main" } })).toBe(1);

  await run({ op: "main", target: home });
  // Nơi đang tắt thì không làm chi nhánh chính được
  await run({ op: "active", target: lake, active: false });
  await expect(run({ op: "main", target: lake })).rejects.toThrow();
  expect(await mains()).toEqual([home]);
  await run({ op: "active", target: lake, active: true });
});

it("Trang Quản lý mở ra: báo cáo là tất cả, trang khác là chi nhánh chính, bấm lọc thì theo bộ lọc", async () => {
  await run({ op: "main", target: lake });
  const owned = await ownedBranches(owner);
  const code = (id: string) => owned.find((b) => b.id === id)!.code;
  // Trống là xem tất cả
  const open = (kind: PageKind, cn?: string) => openingView(owned, kind, cn).selected;
  expect([open("report"), open("list"), open("single")]).toEqual([null, lake, lake]);
  expect([open("report", "all"), open("list", "all"), open("single", "all")]).toEqual([
    null,
    null,
    lake,
  ]);
  for (const kind of ["report", "list", "single"] as const) {
    expect(open(kind, code(home))).toBe(home);
    // Mã lạ trong địa chỉ thì như chưa lọc
    expect(open(kind, "KHONG-CO")).toBe(open(kind));
    // Quán chỉ có một chi nhánh thì trang nào cũng là nơi đó
    expect(openingView([owned[0]], kind, "all").selected).toBe(lake);
  }
  await run({ op: "main", target: home });
});

it("Khách hàng: mỗi chi nhánh một danh sách, xem gộp thì biết khách của nơi nào", async () => {
  const customer = (branchId: string, name: string, phone: string) =>
    prisma.customer.create({ data: { branchId, name, phone, createdBy: owner } });
  await customer(home, "Khách nhà", "0911000001");
  await customer(lake, "Khách hồ", "0911000002");
  const names = async (at: string, also?: string[]) =>
    (await overview(at, also)).customers
      .filter((c) => c.phone.startsWith("091100000"))
      .map((c) => [c.name, c.branchId]);
  expect(await names(home)).toEqual([["Khách nhà", home]]);
  expect(await names(lake)).toEqual([["Khách hồ", lake]]);
  expect(await names(home, [home, lake])).toEqual([
    ["Khách nhà", home],
    ["Khách hồ", lake],
  ]);
  const rows = async (at: string) => {
    const res = await customerFile(request("/api/admin/crm/excel", as(at)), noParams);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const found: string[] = [];
    wb.worksheets[0].eachRow((r) => {
      if (String(r.getCell(2).value).startsWith("091100000"))
        found.push(r.getCell(1).text + " · " + r.getCell(15).text);
    });
    return found.sort();
  };
  expect(await rows(lake)).toEqual(["Khách hồ · Chi nhánh Quảng An"]);
  const main = (await prisma.branch.findUniqueOrThrow({ where: { id: home } })).name;
  expect(await rows(ALL_BRANCHES)).toEqual([
    "Khách hồ · Chi nhánh Quảng An",
    "Khách nhà · " + main,
  ]);
});
