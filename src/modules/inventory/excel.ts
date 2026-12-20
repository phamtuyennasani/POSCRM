import "server-only";
import ExcelJS from "exceljs";
import { z } from "zod";
import { badRequest } from "@/lib/errors";
import { toMilli } from "@/lib/quantity";
import { catalog, type Dashboard, type Profit } from "./reports";
import { commandSchema, type Op } from "./schemas";

const columns = {
  ingredient: [
    "Mã nguyên liệu",
    "Tên",
    "Nhóm",
    "Đơn vị",
    "Giá vốn ban đầu",
    "Tồn tối thiểu",
    "Tồn tối đa",
  ],
  recipes: ["ID đối tượng", "Mã nguyên liệu", "Số lượng cơ sở"],
  purchase: ["Mã nguyên liệu", "Đơn vị mua", "Số lượng", "Đơn giá"],
};
export const sheetType = z.enum(["ingredient", "recipes", "purchase"]);
type Kind = z.infer<typeof sheetType>;
function tab(wb: ExcelJS.Workbook, name: string, headers: string[], rows: unknown[][]) {
  const s = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  s.columns = headers.map((header) => ({ header, width: 29 }));
  s.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  s.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B503B" } };
  s.addRows(rows);
}
export async function template(branchId: string, type: Kind) {
  const wb = new ExcelJS.Workbook();
  const { ingredients, targets } = await catalog(branchId);
  tab(wb, "Dữ liệu", columns[type], []);
  if (type === "recipes")
    tab(
      wb,
      "Món và bán thành phẩm",
      ["ID đối tượng", "Loại", "Tên"],
      targets.map((t) => [t.id, t.target, t.name]),
    );
  tab(
    wb,
    "Nguyên liệu",
    ["Mã nguyên liệu", "Tên", "Đơn vị cơ sở", "Đơn vị mua"],
    ingredients.map((i) => [i.code, i.name, i.unit, i.conversions.map((c) => c.unit).join(", ")]),
  );
  return wb.xlsx.writeBuffer();
}
export async function parseWorkbook(
  branchId: string,
  type: Kind,
  file: ArrayBuffer,
  supplierId?: string,
) {
  if (file.byteLength > 5000000) throw badRequest("Tệp vượt 5 MB");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(file);
  } catch {
    throw badRequest("Chọn tệp Excel .xlsx");
  }
  const s = wb.worksheets[0];
  if (
    !s ||
    s.rowCount > 301 ||
    columns[type].some((col, k) => s.getCell(1, k + 1).text.trim() !== col)
  )
    throw badRequest("Dùng tệp mẫu và nhập tối đa 300 dòng");
  const rows: string[][] = [];
  s.eachRow((r, n) => {
    if (n > 1 && r.hasValues) rows.push(columns[type].map((_, k) => r.getCell(k + 1).text.trim()));
  });
  if (!rows.length) throw badRequest("Tệp trống");
  function qty(v: string) {
    try {
      return toMilli(v);
    } catch {
      throw badRequest("Số lượng không hợp lệ · " + v);
    }
  }
  if (type === "ingredient")
    return commandSchema.parse({
      op: "import",
      rows: rows.map(([code, name, groupName, unit, cost, min, max]) => ({
        op: "ingredient",
        code,
        name,
        groupName,
        unit,
        unitCost: Number(cost),
        minMilli: qty(min || "0"),
        maxMilli: qty(max || "0"),
        costMode: "AVERAGE",
        kind: "RAW",
      })),
    });
  const { ingredients, targets } = await catalog(branchId);
  function ingredientId(code: string) {
    const i = ingredients.find((i) => i.code === code.toUpperCase());
    if (!i) throw badRequest("Không tìm thấy nguyên liệu " + code);
    return i.id;
  }
  if (type === "purchase")
    return commandSchema.parse({
      op: "purchase",
      supplierId,
      draft: true,
      items: rows.map(([code, unit, q, p]) => ({
        ingredientId: ingredientId(code),
        unit,
        quantity: qty(q),
        price: p ? Number(p) : NaN,
      })),
    });
  const map = new Map<string, Op<"recipes">["recipes"][number]>();
  for (const [targetId, code, q] of rows) {
    const t = targets.find((t) => t.id === targetId);
    if (!t) throw badRequest("ID đối tượng không có trong danh mục · " + targetId);
    const recipe = map.get(targetId) ?? {
      targetId,
      target: t.target as Op<"recipes">["recipes"][number]["target"],
      lines: [],
    };
    recipe.lines.push({ ingredientId: ingredientId(code), qtyMilli: qty(q) });
    map.set(targetId, recipe);
  }
  return commandSchema.parse({ op: "recipes", recipes: [...map.values()] });
}
export async function exportProfit(d: Dashboard, p: Profit) {
  const wb = new ExcelJS.Workbook();
  tab(
    wb,
    "Kết quả",
    ["Khoản mục", d.from + " – " + d.to],
    [
      ["Doanh thu bán hàng sau hoàn", p.revenue - p.keptDeposits],
      ["Cọc giữ lại khi hủy đặt bàn", p.keptDeposits],
      ["Giá vốn", -p.cogs],
      ["Phí app", -p.app],
      ["Xuất hủy, nội bộ", -p.waste],
      ...p.other.map((e) => [e.name, e.value]),
      ["Lợi nhuận", p.profit],
      ["Số dòng thiếu giá vốn", p.missing],
      ["Đơn chờ trừ kho", d.pending],
    ],
  );
  for (const [name, rows] of [
    ["Món", p.items],
    ["Nhóm", p.groups],
    ["Kênh", p.channels],
  ] as const)
    tab(
      wb,
      name,
      ["Tên", "Doanh thu", "Giá vốn", "Phí app", "Lãi"],
      rows.map((i) => [i.name, i.revenue, i.cogs, i.fees, i.profit]),
    );
  tab(
    wb,
    "Xuất nhập tồn",
    ["Tên", "Đơn vị", "Đầu", "Nhập", "Xuất", "Cuối", "Giá trị"],
    d.ingredients.map((i) => [
      i.name,
      i.unit,
      i.openingQty / 1000,
      i.incoming / 1000,
      i.outgoing / 1000,
      i.qty / 1000,
      i.value,
    ]),
  );
  return wb.xlsx.writeBuffer();
}
