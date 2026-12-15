// Thực đơn và sơ đồ bàn mẫu để thử màn thu ngân trên máy lập trình (chỉ chạy khi có --demo).
// Thực đơn thật của quán nhập bằng Excel (mục C1.1); món mẫu có mã bắt đầu bằng "DEMO-".
import type { PrismaClient } from "../src/generated/prisma/client";

type Cat = { name: string; parent?: string; station?: string };

export async function seedDemo(prisma: PrismaClient, branchId: string) {
  if (await prisma.product.findFirst({ where: { branchId, code: { startsWith: "DEMO-" } } }))
    return false;
  const stations = new Map(
    (await prisma.station.findMany({ where: { branchId } })).map((s) => [s.name, s.id] as const),
  );
  const cats: Cat[] = [
    { name: "Lẩu", station: "Bếp nóng" },
    { name: "Món chính", station: "Bếp nóng" },
    { name: "Khai vị, gỏi", station: "Bếp lạnh" },
    { name: "Hải sản theo cân", station: "Bếp nóng" },
    { name: "Combo" },
    { name: "Đồ uống", station: "Quầy bar" },
    { name: "Bia, nước đóng chai", parent: "Đồ uống" },
    { name: "Pha chế", parent: "Đồ uống" },
  ];
  const catIds = new Map<string, string>();
  for (const [i, c] of cats.entries()) {
    const row = await prisma.category.create({
      data: {
        branchId,
        name: c.name,
        parentId: c.parent ? catIds.get(c.parent) : null,
        stationId: c.station ? stations.get(c.station) : null,
        sortOrder: i + 1,
      },
    });
    catIds.set(c.name, row.id);
  }
  const spicy = await prisma.noteGroup.create({
    data: {
      branchId,
      name: "Độ cay",
      notes: {
        create: ["Không cay", "Ít cay", "Cay vừa", "Cay nhiều"].map((text, i) => ({
          text,
          sortOrder: i,
        })),
      },
    },
  });
  await prisma.noteGroupLink.createMany({
    data: ["Lẩu", "Món chính", "Khai vị, gỏi"].map((n) => ({
      groupId: spicy.id,
      categoryId: catIds.get(n)!,
    })),
  });
  await prisma.noteGroup.create({
    data: {
      branchId,
      name: "Rau, gia vị",
      allProducts: true,
      notes: {
        create: ["Không hành", "Không rau thơm", "Thêm chanh"].map((text, i) => ({
          text,
          sortOrder: i,
        })),
      },
    },
  });
  const drinkNotes = await prisma.noteGroup.create({
    data: {
      branchId,
      name: "Đồ uống",
      notes: {
        create: ["Ít đá", "Không đá", "Ít đường", "Nóng"].map((text, i) => ({
          text,
          sortOrder: i,
        })),
      },
    },
  });
  await prisma.noteGroupLink.create({
    data: { groupId: drinkNotes.id, categoryId: catIds.get("Pha chế")! },
  });
  const hotpotAdd = await prisma.modifierGroup.create({
    data: {
      branchId,
      name: "Thêm vào lẩu",
      allowQuantity: true,
      modifiers: {
        create: [
          ["Rau thêm", 20000],
          ["Mì tôm", 10000],
          ["Đậu phụ", 15000],
          ["Nấm kim châm", 25000],
        ].map(([name, price], i) => ({ name: String(name), price: Number(price), sortOrder: i })),
      },
    },
  });
  await prisma.productModifierGroup.create({
    data: { groupId: hotpotAdd.id, categoryId: catIds.get("Lẩu")! },
  });
  const sugar = await prisma.modifierGroup.create({
    data: {
      branchId,
      name: "Mức đường",
      minSelect: 1,
      maxSelect: 1,
      modifiers: {
        create: ["100% đường", "70% đường", "50% đường", "Không đường"].map((name, i) => ({
          name,
          sortOrder: i,
        })),
      },
    },
  });
  const topping = await prisma.modifierGroup.create({
    data: {
      branchId,
      name: "Topping",
      maxSelect: 3,
      modifiers: {
        create: [
          ["Trân châu", 8000],
          ["Thạch dừa", 6000],
          ["Kem cheese", 12000],
        ].map(([name, price], i) => ({ name: String(name), price: Number(price), sortOrder: i })),
      },
    },
  });

  type P = {
    code: string;
    name: string;
    cat: string;
    price: number;
    unit?: string;
    byWeight?: boolean;
    alcohol?: boolean;
    variants?: [string, number][];
    mods?: string[];
  };
  const items: P[] = [
    {
      code: "DEMO-L01",
      name: "Lẩu thái hải sản",
      cat: "Lẩu",
      price: 360000,
      unit: "nồi",
      variants: [
        ["Nhỏ", 290000],
        ["Lớn", 360000],
      ],
    },
    { code: "DEMO-L02", name: "Lẩu gà lá é", cat: "Lẩu", price: 320000, unit: "nồi" },
    { code: "DEMO-L03", name: "Lẩu bò nhúng giấm", cat: "Lẩu", price: 340000, unit: "nồi" },
    { code: "DEMO-M01", name: "Bò lúc lắc", cat: "Món chính", price: 165000, unit: "đĩa" },
    { code: "DEMO-M02", name: "Gà nướng mật ong", cat: "Món chính", price: 185000, unit: "con" },
    { code: "DEMO-M03", name: "Cơm chiên hải sản", cat: "Món chính", price: 95000, unit: "đĩa" },
    { code: "DEMO-M04", name: "Rau muống xào tỏi", cat: "Món chính", price: 55000, unit: "đĩa" },
    { code: "DEMO-K01", name: "Gỏi cuốn tôm thịt", cat: "Khai vị, gỏi", price: 65000, unit: "đĩa" },
    { code: "DEMO-K02", name: "Nộm bò bóp thấu", cat: "Khai vị, gỏi", price: 85000, unit: "đĩa" },
    { code: "DEMO-K03", name: "Khoai tây chiên", cat: "Khai vị, gỏi", price: 45000, unit: "đĩa" },
    {
      code: "DEMO-H01",
      name: "Cá chẽm hấp xì dầu",
      cat: "Hải sản theo cân",
      price: 450000,
      byWeight: true,
    },
    {
      code: "DEMO-H02",
      name: "Tôm sú nướng muối ớt",
      cat: "Hải sản theo cân",
      price: 650000,
      byWeight: true,
    },
    {
      code: "DEMO-H03",
      name: "Cua thịt rang me",
      cat: "Hải sản theo cân",
      price: 780000,
      byWeight: true,
    },
    {
      code: "DEMO-B01",
      name: "Bia Tiger",
      cat: "Bia, nước đóng chai",
      price: 25000,
      unit: "chai",
      alcohol: true,
    },
    {
      code: "DEMO-B02",
      name: "Bia Hà Nội",
      cat: "Bia, nước đóng chai",
      price: 20000,
      unit: "chai",
      alcohol: true,
    },
    { code: "DEMO-B03", name: "Nước suối", cat: "Bia, nước đóng chai", price: 10000, unit: "chai" },
    { code: "DEMO-B04", name: "Coca Cola", cat: "Bia, nước đóng chai", price: 15000, unit: "lon" },
    {
      code: "DEMO-P01",
      name: "Trà đào cam sả",
      cat: "Pha chế",
      price: 45000,
      unit: "ly",
      variants: [
        ["M", 45000],
        ["L", 55000],
      ],
      mods: [sugar.id, topping.id],
    },
    {
      code: "DEMO-P02",
      name: "Nước cam ép",
      cat: "Pha chế",
      price: 40000,
      unit: "ly",
      mods: [sugar.id],
    },
    { code: "DEMO-P03", name: "Cà phê sữa đá", cat: "Pha chế", price: 30000, unit: "ly" },
    { code: "DEMO-P04", name: "Trà đá", cat: "Pha chế", price: 5000, unit: "ly" },
    { code: "DEMO-P05", name: "Khăn lạnh", cat: "Pha chế", price: 3000, unit: "cái" },
  ];
  const ids = new Map<string, string>();
  for (const [i, p] of items.entries()) {
    const row = await prisma.product.create({
      data: {
        branchId,
        code: p.code,
        name: p.name,
        categoryId: catIds.get(p.cat)!,
        price: p.price,
        unit: p.byWeight ? "kg" : (p.unit ?? "phần"),
        byWeight: p.byWeight ?? false,
        alcoholTobacco: p.alcohol ?? false,
        taxRate: p.alcohol ? "R10" : "DEFAULT",
        sortOrder: i + 1,
        variants: p.variants
          ? { create: p.variants.map(([name, price], j) => ({ name, price, sortOrder: j })) }
          : undefined,
        modifierLinks: p.mods
          ? { create: p.mods.map((groupId, j) => ({ groupId, sortOrder: j })) }
          : undefined,
      },
    });
    ids.set(p.code, row.id);
  }
  await prisma.product.create({
    data: {
      branchId,
      code: "DEMO-C01",
      name: "Combo gia đình 4 người",
      kind: "COMBO",
      unit: "set",
      categoryId: catIds.get("Combo")!,
      price: 899000,
      sortOrder: 100,
      comboItems: {
        create: [
          { productId: ids.get("DEMO-L01")!, quantity: 1, sortOrder: 0 },
          { productId: ids.get("DEMO-K01")!, quantity: 1, sortOrder: 1 },
          { productId: ids.get("DEMO-P04")!, quantity: 4, sortOrder: 2 },
        ],
      },
    },
  });
  await prisma.product.create({
    data: {
      branchId,
      code: "DEMO-C02",
      name: "Combo trưa tự chọn",
      kind: "COMBO",
      unit: "set",
      categoryId: catIds.get("Combo")!,
      price: 129000,
      sortOrder: 101,
      comboGroups: {
        create: [
          {
            name: "Món chính",
            minSelect: 1,
            maxSelect: 1,
            sortOrder: 0,
            items: {
              create: ["DEMO-M01", "DEMO-M02", "DEMO-M03"].map((c, j) => ({
                productId: ids.get(c)!,
                sortOrder: j,
                extraPrice: c === "DEMO-M02" ? 20000 : 0,
              })),
            },
          },
          {
            name: "Đồ uống",
            minSelect: 1,
            maxSelect: 2,
            sortOrder: 1,
            items: {
              create: ["DEMO-P02", "DEMO-P03", "DEMO-P04"].map((c, j) => ({
                productId: ids.get(c)!,
                sortOrder: j,
              })),
            },
          },
        ],
      },
    },
  });
  const areas: [string, string, number, number][] = [
    ["Tầng 1", "Bàn ", 1, 12],
    ["Sân vườn", "S", 1, 6],
    ["Phòng VIP", "VIP ", 1, 2],
  ];
  for (const [i, [name, prefix, start, count]] of areas.entries()) {
    const a = await prisma.area.create({ data: { branchId, name, sortOrder: i + 1 } });
    await prisma.diningTable.createMany({
      data: Array.from({ length: count }, (_, j) => ({
        branchId,
        areaId: a.id,
        name: `${prefix}${start + j}`,
        seats: name === "Phòng VIP" ? 10 : 4,
        sortOrder: j + 1,
      })),
    });
  }
  await prisma.cancelReason.createMany({
    data: [
      ["ITEM", "Khách đổi món"],
      ["ITEM", "Gọi nhầm"],
      ["ITEM", "Bếp hết nguyên liệu"],
      ["ITEM", "Món lỗi, làm lại"],
      ["ITEM", "Khách chờ lâu, không lấy nữa"],
      ["ORDER", "Khách bỏ về"],
      ["ORDER", "Mở nhầm bàn"],
      ["DISCOUNT", "Khách quen"],
      ["DISCOUNT", "Món ra chậm"],
      ["DISCOUNT", "Chủ quán mời"],
      ["DISCOUNT", "Sinh nhật"],
      ["DISCOUNT", "Nhân viên"],
    ].map(([kind, text], i) => ({
      branchId,
      kind: kind as "ITEM" | "ORDER" | "DISCOUNT",
      text,
      sortOrder: i,
    })),
  });
  return true;
}
