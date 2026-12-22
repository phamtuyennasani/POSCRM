import { beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { createCategory } from "@/modules/menu/categories";
import { saveProduct, listProducts, setSoldOut, getProduct } from "@/modules/menu/products";
import { saveModifierGroup, saveNoteGroup } from "@/modules/menu/options";
import { getCatalog } from "@/modules/menu/catalog";
import { importMenu, exportMenu, MENU_COLUMNS } from "@/modules/menu/excel";
import { ensureSeed, loginAs } from "./helpers";

let actor: ReturnType<typeof actorOf>;
let catId: string;
let stationId: string;

beforeAll(async () => {
  await ensureSeed();
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: "Máy thử", ip: null, userAgent: null, token: null });
  stationId = (await prisma.station.findFirstOrThrow({ where: { name: "Bếp nóng" } })).id;
  catId = (await createCategory(actor, { name: "Món nước thử", stationId, active: true })).id;
});

async function xlsx(rows: (string | number)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Thực đơn");
  ws.addRow(MENU_COLUMNS.map((c) => c.header));
  rows.forEach((r) => ws.addRow(r));
  const buf = await wb.xlsx.writeBuffer();
  return buf instanceof ArrayBuffer ? buf : new Uint8Array(buf as unknown as ArrayBuffer).buffer;
}

describe("1A.1 thực đơn", () => {
  it("thêm món có cỡ, topping, ghi chú mẫu; món nhận khu chế biến theo nhóm", async () => {
    const mods = await saveModifierGroup(actor, null, {
      name: "Thêm",
      minSelect: 0,
      maxSelect: 0,
      allowQuantity: true,
      active: true,
      modifiers: [
        { name: "Trứng", price: 5000, active: true },
        { name: "Quẩy", price: 3000, active: true },
      ],
      categoryIds: [catId],
    });
    await saveNoteGroup(actor, null, {
      name: "Rau",
      allProducts: true,
      active: true,
      notes: ["Không hành", "Không rau thơm"],
      categoryIds: [],
    });
    const p = await saveProduct(actor, null, {
      name: "Phở bò tái",
      categoryId: catId,
      price: 55000,
      variants: [
        { name: "Nhỏ", price: 45000 },
        { name: "Lớn", price: 65000 },
      ],
    });
    expect(p.code).toMatch(/^M\d{3}$/);
    const cat = await getCatalog(actor.branchId);
    const item = cat.products.find((x) => x.id === p.id)!;
    expect(item.stationId).toBe(stationId);
    expect(item.variants.map((v) => v.name)).toEqual(["Nhỏ", "Lớn"]);
    expect(item.modifierGroupIds).toContain(mods.id);
    expect(item.noteGroupIds.length).toBeGreaterThan(0);
  });

  // T1A.14 Tìm món: gõ "pho bo" ra "Phở bò"
  it("T1A.14 tìm không dấu: pho bo ra Phở bò", async () => {
    const rows = await listProducts(actor.branchId, { q: "pho bo", status: "all" });
    expect(rows.map((r) => r.name)).toContain("Phở bò tái");
    const cat = await getCatalog(actor.branchId);
    expect(cat.products.filter((x) => x.searchKey.includes("pho bo")).map((x) => x.name)).toContain(
      "Phở bò tái",
    );
  });

  it("đổi giá món ghi nhật ký sửa giá; cỡ bị bỏ thì ẩn", async () => {
    const p = (await listProducts(actor.branchId, { q: "Phở bò tái", status: "all" }))[0];
    const detail = await getProduct(actor.branchId, p.id);
    await saveProduct(actor, p.id, {
      ...detail,
      price: 60000,
      variants: [detail.variants[1]],
      image: undefined,
    });
    const after = await getProduct(actor.branchId, p.id);
    expect(after.price).toBe(60000);
    expect(after.variants.map((v) => v.name)).toEqual(["Lớn"]);
    const log = await prisma.auditLog.findFirst({
      where: { entityId: p.id, action: "product.price_change" },
    });
    // Món bán theo cỡ: nhật ký ghi giá từng cỡ, là giá khách trả (KE-HOACH quyết định 75)
    expect(log?.before).toEqual({ gia: "Nhỏ 45.000, Lớn 65.000" });
    expect(log?.after).toEqual({ gia: "Lớn 65.000" });
    expect(log?.sensitive).toBe(true);
  });

  it("combo không chứa combo; nhóm tự chọn phải đủ món để chọn", async () => {
    const a = await saveProduct(actor, null, { name: "Trà đá", categoryId: catId, price: 5000 });
    const combo = await saveProduct(actor, null, {
      name: "Combo trưa",
      categoryId: catId,
      kind: "COMBO",
      price: 70000,
      combo: { items: [{ productId: a.id, quantity: 1 }], groups: [] },
    });
    await expect(
      saveProduct(actor, null, {
        name: "Combo lồng",
        categoryId: catId,
        kind: "COMBO",
        price: 1,
        combo: { items: [{ productId: combo.id, quantity: 1 }], groups: [] },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      saveProduct(actor, null, {
        name: "Combo thiếu",
        categoryId: catId,
        kind: "COMBO",
        price: 1,
        combo: {
          items: [],
          groups: [{ name: "Chọn 2", minSelect: 2, maxSelect: 2, items: [{ productId: a.id }] }],
        },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("hết món tạm thời: tự mở lại sau giờ cài đặt", async () => {
    const p = (await listProducts(actor.branchId, { q: "tra da", status: "all" }))[0];
    const r = await setSoldOut(actor, p.id, true);
    expect(r.soldOutUntil!.getTime()).toBeGreaterThan(Date.now());
    expect(r.soldOutUntil!.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3600_000);
    let cat = await getCatalog(actor.branchId);
    expect(cat.products.find((x) => x.id === p.id)!.soldOut).toBe(true);
    // Giả lập đã qua giờ mở lại
    await prisma.product.update({
      where: { id: p.id },
      data: { soldOutUntil: new Date(Date.now() - 1000) },
    });
    cat = await getCatalog(actor.branchId);
    expect(cat.products.find((x) => x.id === p.id)!.soldOut).toBe(false);
  });
});

// T1A.13 Nhập Excel: file có dòng lỗi thì không nhập dòng nào và báo đúng dòng lỗi
describe("T1A.13 nhập thực đơn từ Excel", () => {
  it("có dòng lỗi thì không nhập dòng nào, báo đúng số dòng", async () => {
    const before = await prisma.product.count();
    const file = await xlsx([
      ["", "Bún chả", "Món chính", "", "phần", 50000, "", "8%", "", "Bếp nóng", "", "", "Có"],
      ["", "Nem rán", "Món chính", "", "đĩa", "năm mươi", "", "", "", "", "", "", ""],
      ["", "Bia Hà Nội", "Đồ uống", "", "chai", 20000, "", "10%", "Có", "Quầy bar", "", "", ""],
      ["", "Cá", "Món theo cân", "", "", 400000, "Có", "Thuế lạ", "", "Bếp xa", "", "", ""],
    ]);
    const r = await importMenu(actor, file);
    expect(r.imported).toBe(0);
    expect(r.errors.map((e) => e.row)).toEqual([3, 5, 5]);
    expect(await prisma.product.count()).toBe(before);
  });

  it("file đúng thì nhập đủ, tạo nhóm còn thiếu; xuất ra rồi nhập lại không sinh món trùng", async () => {
    const file = await xlsx([
      [
        "BC01",
        "Bún chả",
        "Món chính",
        "Món ăn",
        "phần",
        "50.000",
        "",
        "8%",
        "",
        "Bếp nóng",
        "",
        "",
        "Có",
      ],
      [
        "BIA01",
        "Bia Hà Nội",
        "Đồ uống",
        "",
        "chai",
        20000,
        "",
        "10%",
        "Có",
        "Quầy bar",
        "",
        "",
        "",
      ],
      ["CA01", "Cá chẽm", "Hải sản", "", "", 450000, "Có", "", "", "Bếp nóng", "", "", ""],
      [
        "NUOC",
        "Nước cam",
        "Đồ uống",
        "",
        "ly",
        30000,
        "",
        "",
        "",
        "",
        "Nhỏ:30000; Lớn:40000",
        "",
        "",
      ],
    ]);
    const r = await importMenu(actor, file);
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(4);
    const fish = await prisma.product.findFirstOrThrow({ where: { code: "CA01" } });
    expect(fish.byWeight).toBe(true);
    expect(fish.unit).toBe("kg");
    const beer = await prisma.product.findFirstOrThrow({ where: { code: "BIA01" } });
    expect(beer.alcoholTobacco).toBe(true);
    expect(beer.taxRate).toBe("R10");
    const bc = await prisma.product.findFirstOrThrow({
      where: { code: "BC01" },
      include: { category: true },
    });
    expect(bc.price).toBe(50000);
    expect(bc.category.name).toBe("Món chính");
    const count = await prisma.product.count({ where: { deletedAt: null } });
    const again = await importMenu(actor, new Uint8Array(await exportMenu(actor.branchId)).buffer);
    expect(again.errors).toEqual([]);
    expect(again.created).toBe(0);
    expect(await prisma.product.count({ where: { deletedAt: null } })).toBe(count);
  });

  it("nhập lại món có cỡ: cỡ cùng tên giữ mã, SKU và trạng thái ẩn nên giá riêng, định lượng còn nguyên", async () => {
    const category = await createCategory(actor, { name: "Cỡ Excel", active: true });
    const { id } = await saveProduct(actor, null, {
      name: "Trà cỡ",
      code: "TRACO",
      categoryId: category.id,
      price: 30000,
      variants: [
        { name: "Nhỏ", code: "TRA-N", price: 30000 },
        { name: "Lớn", code: "TRA-L", price: 40000 },
        { name: "Khổng lồ", code: "TRA-K", price: 60000, active: false },
        { name: "Bỏ", price: 1000 },
      ],
    });
    const sizes = () =>
      prisma.productVariant.findMany({
        where: { productId: id, deletedAt: null },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true, code: true, price: true, active: true },
      });
    const before = await sizes();
    const again = await importMenu(actor, new Uint8Array(await exportMenu(actor.branchId)).buffer);
    expect(again.errors).toEqual([]);
    expect(await sizes()).toEqual(before);

    const row = (variants: string) => [
      ["TRACO", "Trà cỡ", "Cỡ Excel", "", "ly", 30000, "", "", "", "", variants, "", "Có"],
    ];
    await importMenu(actor, await xlsx(row("lớn:45000; Nhỏ:32000; Vừa:36000; Khổng lồ:60000")));
    const after = await sizes();
    expect(after.map((v) => [v.name, v.price, v.code, v.active])).toEqual([
      ["lớn", 45000, "TRA-L", true],
      ["Nhỏ", 32000, "TRA-N", true],
      ["Vừa", 36000, null, true],
      ["Khổng lồ", 60000, "TRA-K", false],
    ]);
    expect(after[0].id).toBe(before[1].id);
    expect(after[1].id).toBe(before[0].id);
    expect(after[3].id).toBe(before[2].id);
  });
});
