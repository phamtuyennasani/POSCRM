import { beforeAll, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ALL_BRANCHES, BRANCH_HEADER } from "@/lib/branch-scope";
import { createSession, SESSION_COOKIE } from "@/modules/auth/session";
import { branchAction, manageBranch } from "@/modules/extensions/branches";
import { MENU_COLUMNS } from "@/modules/menu/excel";
import { loadMenus } from "@/components/menu/load";
import { GET as listProducts, POST as addProduct } from "@/app/api/admin/menu/products/route";
import { PUT as saveProduct } from "@/app/api/admin/menu/products/[id]/route";
import { POST as bulkProducts } from "@/app/api/admin/menu/products/bulk/route";
import { GET as listCategories, POST as addCategory } from "@/app/api/admin/menu/categories/route";
import { GET as exportFile } from "@/app/api/admin/menu/export/route";
import { POST as importFile } from "@/app/api/admin/menu/import/route";
import { GET as priceLists } from "@/app/api/admin/price-lists/route";
import { ensureSeed, noParams, params, request } from "./helpers";

// Thực đơn ở trang Quản lý xem gộp mọi chi nhánh (quyết định 146): trang Món là một bảng chung có cột Chi nhánh,
// sửa dòng nào ghi vào chi nhánh của dòng đó; nhóm món, topping, bảng giá thì mỗi chi nhánh một khối.

const PRODUCTS = "/api/admin/menu/products";
const HEADERS = MENU_COLUMNS.map((c) => c.header);

let home: string, lake: string, stranger: string, token: string;
const cats: Record<string, string> = {};
const dishes: Record<string, string> = {};

/** Yêu cầu của chủ quán; `at` là chi nhánh của khối đang bấm, "all" là trang đang xem tất cả. */
const as = (at: string, body?: unknown, method?: string) => ({
  token,
  method,
  body,
  headers: { [BRANCH_HEADER]: at },
});

type Row = { id: string; name: string; branchId: string; active: boolean; price: number };
async function productsAt(at: string) {
  const res = await listProducts(request(PRODUCTS, as(at)), noParams);
  expect(res.status).toBe(200);
  return ((await res.json()) as { products: Row[] }).products;
}

async function addDish(at: string, name: string, categoryId: string, price: number, code?: string) {
  const res = await addProduct(
    request(PRODUCTS, as(at, { name, categoryId, price, code })),
    noParams,
  );
  return { status: res.status, id: res.ok ? ((await res.json()) as { id: string }).id : "" };
}

async function sheetOf(at: string) {
  const res = await exportFile(request("/api/admin/menu/export", as(at)), noParams);
  expect(res.status).toBe(200);
  const file = await res.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file);
  const ws = wb.worksheets[0];
  const header = (ws.getRow(1).values as unknown[]).slice(1).map(String);
  const rows: Record<string, string>[] = [];
  ws.eachRow((r, n) => {
    if (n > 1) rows.push(Object.fromEntries(header.map((h, i) => [h, r.getCell(i + 1).text])));
  });
  return { file, header, rows };
}

function upload(at: string, file: ArrayBuffer, dryRun: boolean) {
  const form = new FormData();
  form.append("file", new Blob([file]), "thuc-don.xlsx");
  return importFile(
    new Request(`http://localhost/api/admin/menu/import${dryRun ? "?kiem-tra=1" : ""}`, {
      method: "POST",
      headers: { cookie: `${SESSION_COOKIE}=${token}`, [BRANCH_HEADER]: at },
      body: form,
    }),
    noParams,
  );
}

beforeAll(async () => {
  // Một chủ quán riêng với hai chi nhánh riêng của bài này: các bài khác thêm món, thêm chi nhánh cho chủ quán
  // mẫu cũng không làm lệch số ở đây, và bài này không đổi số chi nhánh của chủ quán mẫu.
  const seed = (await ensureSeed()).branch.id;
  const owner = await prisma.user.create({
    data: { username: "chu.thuc.don", displayName: "Chủ thực đơn" },
  });
  const role = await prisma.role.findFirstOrThrow({ where: { branchId: seed, code: "OWNER" } });
  // Mở chi nhánh cần đang là chủ một nơi: mượn quyền ở chi nhánh mẫu rồi trả lại ngay
  const lent = { userId: owner.id, branchId: seed };
  await prisma.userBranchRole.create({ data: { ...lent, roleId: role.id } });
  const open = async (code: string, name: string) =>
    (
      await manageBranch(
        { branchId: seed, userId: owner.id, userName: owner.displayName },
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
  home = await open("TDA", "Chi nhánh Bờ Hồ");
  lake = await open("TDB", "Chi nhánh Hồ Tây");
  await prisma.userBranchRole.delete({ where: { userId_branchId: lent } });
  token = (await createSession({ userId: owner.id, branchId: home, hours: 1 })).token;
  for (const [key, at, name] of [
    ["home", home, "Món nước"],
    ["lake", lake, "Món nước"],
  ]) {
    const res = await addCategory(
      request("/api/admin/menu/categories", as(at, { name })),
      noParams,
    );
    cats[key] = ((await res.json()) as { id: string }).id;
  }
  // Hai chi nhánh cố ý dùng chung mã món: mỗi nơi một thực đơn, mã chỉ là duy nhất trong từng chi nhánh
  dishes.homePho = (await addDish(home, "Phở bò", cats.home, 55_000, "TD01")).id;
  dishes.homeTea = (await addDish(home, "Trà đá", cats.home, 5_000, "TD02")).id;
  dishes.lakePho = (await addDish(lake, "Phở bò Hồ Tây", cats.lake, 65_000, "TD01")).id;
  // Quán của người khác nằm chung máy chủ
  stranger = (await prisma.branch.create({ data: { code: "TDX", name: "Quán khác" } })).id;
  const cat = await prisma.category.create({ data: { branchId: stranger, name: "Nhóm lạ" } });
  dishes.stranger = (
    await prisma.product.create({
      data: { branchId: stranger, categoryId: cat.id, code: "TD01", name: "Món lạ", price: 1 },
    })
  ).id;
});

it("Trang Món xem tất cả là hợp món của các chi nhánh mình làm chủ, mỗi dòng ghi rõ chi nhánh", async () => {
  const [all, atHome, atLake] = await Promise.all([
    productsAt(ALL_BRANCHES),
    productsAt(home),
    productsAt(lake),
  ]);
  expect(atHome.map((p) => p.id).sort()).toEqual([dishes.homePho, dishes.homeTea].sort());
  expect(atLake.map((p) => p.id)).toEqual([dishes.lakePho]);
  expect(all.map((p) => p.id).sort()).toEqual([...atHome, ...atLake].map((p) => p.id).sort());
  expect(all.find((p) => p.id === dishes.homePho)?.branchId).toBe(home);
  expect(all.find((p) => p.id === dishes.lakePho)?.branchId).toBe(lake);
  expect(all.map((p) => p.branchId)).not.toContain(stranger);
  expect(all.map((p) => p.id)).not.toContain(dishes.stranger);
  // Trang Món dựng từ cùng dữ liệu: mỗi chi nhánh một bộ món, nhóm món của riêng nơi đó
  const menus = await loadMenus([home, lake]);
  expect(menus.map((m) => m.branchId)).toEqual([home, lake]);
  expect(menus.flatMap((m) => m.products.map((p) => p.id)).sort()).toEqual(
    all.map((p) => p.id).sort(),
  );
  expect(menus[1].categories.map((c) => c.id)).toEqual([cats.lake]);
  // Bộ lọc của danh sách áp cho từng chi nhánh như cũ
  const found = await listProducts(request(PRODUCTS + "?q=pho", as(ALL_BRANCHES)), noParams);
  const names = ((await found.json()) as { products: Row[] }).products.map((p) => p.name);
  expect(names.sort()).toEqual(["Phở bò", "Phở bò Hồ Tây"]);
});

it("Gửi mã chi nhánh của quán khác thì bị chặn; trang Quản lý quên ghi chi nhánh thì bị từ chối", async () => {
  expect((await listProducts(request(PRODUCTS, as(stranger)), noParams)).status).toBe(403);
  const dish = { name: "Trộm", categoryId: cats.home, price: 1 };
  expect((await addProduct(request(PRODUCTS, as(stranger, dish)), noParams)).status).toBe(403);
  const forgot = await listProducts(
    request(PRODUCTS, { token, headers: { referer: "http://localhost/quan-ly/mon" } }),
    noParams,
  );
  expect(forgot.status).toBe(400);
  expect(await prisma.product.count({ where: { name: "Trộm" } })).toBe(0);
});

it("Đang xem tất cả thì lệnh ghi bị từ chối, không ghi bừa vào chi nhánh nào", async () => {
  const before = await prisma.product.count();
  const dish = { name: "Món không rõ nơi", categoryId: cats.home, price: 10_000 };
  const tries = await Promise.all([
    addProduct(request(PRODUCTS, as(ALL_BRANCHES, dish)), noParams),
    saveProduct(
      request(`${PRODUCTS}/${dishes.homePho}`, as(ALL_BRANCHES, dish, "PUT")),
      params({ id: dishes.homePho }),
    ),
    bulkProducts(
      request(PRODUCTS + "/bulk", as(ALL_BRANCHES, { ids: [dishes.homePho], active: false })),
      noParams,
    ),
    addCategory(
      request("/api/admin/menu/categories", as(ALL_BRANCHES, { name: "Nhóm không rõ nơi" })),
      noParams,
    ),
  ]);
  expect(tries.map((r) => r.status)).toEqual([400, 400, 400, 400]);
  expect(await prisma.product.count()).toBe(before);
  expect(await prisma.category.count({ where: { name: "Nhóm không rõ nơi" } })).toBe(0);
  const pho = await prisma.product.findUniqueOrThrow({ where: { id: dishes.homePho } });
  expect(pho).toMatchObject({ name: "Phở bò", active: true });
});

it("Sửa, thêm, sửa hàng loạt từ bảng gộp đều ghi vào đúng chi nhánh của dòng", async () => {
  const edit = (at: string, id: string, categoryId: string) =>
    saveProduct(
      request(
        `${PRODUCTS}/${id}`,
        as(at, { name: "Phở bò Hồ Tây", categoryId, price: 70_000 }, "PUT"),
      ),
      params({ id }),
    );
  expect((await edit(lake, dishes.lakePho, cats.lake)).status).toBe(200);
  expect(await prisma.product.findUniqueOrThrow({ where: { id: dishes.lakePho } })).toMatchObject({
    branchId: lake,
    price: 70_000,
  });
  // Dòng của Hồ Tây gửi nhầm chi nhánh chính: không tìm thấy món, không ghi gì
  expect((await edit(home, dishes.lakePho, cats.home)).status).toBe(404);
  // Nhóm món của nơi này không gán được cho món thêm ở nơi kia
  expect((await addDish(home, "Món lạc nhóm", cats.lake, 10_000)).status).toBe(400);
  const added = await addDish(lake, "Bún chả Hồ Tây", cats.lake, 60_000);
  expect(added.status).toBe(200);
  expect((await prisma.product.findUniqueOrThrow({ where: { id: added.id } })).branchId).toBe(lake);
  const log = await prisma.auditLog.findFirstOrThrow({
    where: { action: "product.create", entityId: added.id },
  });
  expect(log.branchId).toBe(lake);

  // Chọn món của hai chi nhánh rồi ngừng bán: mỗi chi nhánh một lệnh, lệnh nào chỉ sửa món của nơi đó
  const ids = [dishes.homeTea, dishes.lakePho];
  const stop = (at: string) =>
    bulkProducts(request(PRODUCTS + "/bulk", as(at, { ids, active: false })), noParams);
  expect(await (await stop(home)).json()).toEqual({ count: 1 });
  const active = async (id: string) =>
    (await prisma.product.findUniqueOrThrow({ where: { id } })).active;
  expect([await active(dishes.homeTea), await active(dishes.lakePho)]).toEqual([false, true]);
  expect(await (await stop(lake)).json()).toEqual({ count: 1 });
  expect(await active(dishes.lakePho)).toBe(false);
  const all = await productsAt(ALL_BRANCHES);
  expect(
    all
      .filter((p) => !p.active)
      .map((p) => p.id)
      .sort(),
  ).toEqual([...ids].sort());
});

it("Xuất Excel theo phạm vi đang xem: tất cả thì gộp và có cột Chi nhánh, một nơi thì như cũ", async () => {
  const one = await sheetOf(home);
  expect(one.header).toEqual(HEADERS);
  expect(one.rows.map((r) => r["Tên món"]).sort()).toEqual(["Phở bò", "Trà đá"]);
  const all = await sheetOf(ALL_BRANCHES);
  // Cột Chi nhánh đứng cuối để các cột nhập không đổi chỗ
  expect(all.header).toEqual([...HEADERS, "Chi nhánh"]);
  const place = (name: string) => all.rows.find((r) => r["Tên món"] === name)?.["Chi nhánh"];
  expect(place("Phở bò")).toBe("Chi nhánh Bờ Hồ");
  expect(place("Phở bò Hồ Tây")).toBe("Chi nhánh Hồ Tây");
  expect(all.rows).toHaveLength(one.rows.length + (await sheetOf(lake)).rows.length);
  expect(all.rows.map((r) => r["Tên món"])).not.toContain("Món lạ");
});

it("Nhập file xuất gộp vào một chi nhánh chỉ nhận dòng của chi nhánh đó, không ghi đè món trùng mã", async () => {
  const { file, rows } = await sheetOf(ALL_BRANCHES);
  const mine = rows.filter((r) => r["Chi nhánh"] === "Chi nhánh Hồ Tây").length;
  expect((await upload(ALL_BRANCHES, file, true)).status).toBe(400);
  const check = await upload(lake, file, true);
  expect(await check.json()).toMatchObject({
    rows: mine,
    skipped: rows.length - mine,
    errors: [],
  });
  const before = await prisma.product.count({ where: { deletedAt: null } });
  const done = await upload(lake, file, false);
  expect(await done.json()).toMatchObject({
    created: 0,
    updated: mine,
    skipped: rows.length - mine,
    errors: [],
  });
  expect(await prisma.product.count({ where: { deletedAt: null } })).toBe(before);
  // Hai nơi cùng có mã TD01: món của Hồ Tây không bị dòng của chi nhánh chính ghi đè, và ngược lại
  const td01 = await prisma.product.findMany({
    where: { code: "TD01", branchId: { in: [home, lake] } },
    select: { branchId: true, name: true, price: true },
  });
  expect(td01).toContainEqual({ branchId: home, name: "Phở bò", price: 55_000 });
  expect(td01).toContainEqual({ branchId: lake, name: "Phở bò Hồ Tây", price: 70_000 });

  // File chỉ có món của chi nhánh khác thì báo rõ, không nhập gì
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Thực đơn");
  ws.addRow([...HEADERS, "Chi nhánh"]);
  ws.addRow([
    "TD09",
    "Món nơi khác",
    "Món nước",
    "",
    "phần",
    9_000,
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "Quán khác",
  ]);
  const other = await upload(lake, (await wb.xlsx.writeBuffer()) as ArrayBuffer, false);
  expect(other.status).toBe(400);
  expect((await other.json()).error.message).toContain("Chi nhánh Hồ Tây");
  expect(await prisma.product.count({ where: { name: "Món nơi khác" } })).toBe(0);
});

it("Nhóm món, bảng giá mỗi chi nhánh một khối: đọc từng nơi, không có chế độ gộp", async () => {
  const groups = async (at: string) => {
    const res = await listCategories(request("/api/admin/menu/categories", as(at)), noParams);
    return { status: res.status, body: await res.json() };
  };
  expect((await groups(lake)).body.categories.map((c: { id: string }) => c.id)).toEqual([
    cats.lake,
  ]);
  expect((await groups(home)).body.categories.map((c: { id: string }) => c.id)).toContain(
    cats.home,
  );
  expect((await groups(ALL_BRANCHES)).status).toBe(400);
  const lists = async (at: string) => {
    const res = await priceLists(request("/api/admin/price-lists", as(at)), noParams);
    return res.status === 200
      ? ((await res.json()) as { rows: { name: string }[] }).rows.map((r) => r.name)
      : res.status;
  };
  expect(await lists(lake)).toEqual(expect.arrayContaining(["Phở bò Hồ Tây"]));
  expect(await lists(lake)).not.toContain("Phở bò");
  expect(await lists(ALL_BRANCHES)).toBe(400);
});
