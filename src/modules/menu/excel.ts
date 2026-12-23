import "server-only";
import ExcelJS from "exceljs";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { ensureCategoryPath } from "./categories";
import { TAX_RATE_LABELS, type TaxRateCodeValue } from "./labels";
import { searchKey } from "@/lib/text";

// Nhập và xuất thực đơn bằng Excel (1A.1.12, 1A.1.13). Hai chiều dùng cùng một cấu trúc cột.
// Nhập là "tất cả hoặc không": có một dòng lỗi thì không nhập dòng nào và báo đúng số dòng.
// Combo không nhập bằng Excel (khai báo ở trang Combo).

export const MENU_COLUMNS = [
  { key: "code", header: "Mã món", width: 12 },
  { key: "name", header: "Tên món", width: 32 },
  { key: "category", header: "Nhóm", width: 20 },
  { key: "parent", header: "Nhóm cha", width: 18 },
  { key: "unit", header: "Đơn vị", width: 10 },
  { key: "price", header: "Giá bán", width: 12 },
  { key: "byWeight", header: "Bán theo cân", width: 13 },
  { key: "tax", header: "Thuế suất", width: 20 },
  { key: "alcohol", header: "Bia rượu thuốc lá", width: 17 },
  { key: "station", header: "Khu chế biến", width: 16 },
  { key: "variants", header: "Cỡ (tên:giá; tên:giá)", width: 30 },
  { key: "description", header: "Mô tả", width: 30 },
  { key: "active", header: "Đang bán", width: 10 },
] as const;

type ColKey = (typeof MENU_COLUMNS)[number]["key"];

/**
 * Cột chỉ có trong file xuất gộp nhiều chi nhánh, đứng cuối để các cột nhập không đổi chỗ. Khi nhập, dòng ghi
 * tên chi nhánh khác với nơi đang nhập thì bỏ qua: mã món của các chi nhánh trùng nhau, nhập lẫn là ghi đè.
 */
const BRANCH_COLUMN = { key: "branch", header: "Chi nhánh", width: 24 } as const;

const yes = (v: string) => ["co", "x", "1", "true", "yes", "dung"].includes(searchKey(v));

function taxFromText(v: string): TaxRateCodeValue | null {
  const k = searchKey(v).replace(/\s/g, "");
  if (!k || k === "theocaidatchung" || k === "macdinh") return "DEFAULT";
  if (k === "10%" || k === "10") return "R10";
  if (k === "8%" || k === "8") return "R8";
  if (k === "5%" || k === "5") return "R5";
  if (k === "0%" || k === "0") return "R0";
  if (k === "khongchiuthue" || k === "kct") return "EXEMPT";
  return null;
}

function parsePrice(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : null;
  const s = String(v ?? "").replace(/[.,\s₫đ]/g, "");
  if (!/^\d+$/.test(s)) return null;
  return Number(s);
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if ("richText" in v)
      return v.richText
        .map((r) => r.text)
        .join("")
        .trim();
    if ("result" in v) return String(v.result ?? "").trim();
    if ("text" in v) return String(v.text).trim();
  }
  return String(v).trim();
}

/** Các dòng thực đơn theo đúng cột của file nhập (dùng cho xuất thực đơn và xuất toàn bộ dữ liệu). */
export async function menuRows(branchId: string): Promise<Record<ColKey, string | number>[]> {
  const [products, categories, stations] = await Promise.all([
    prisma.product.findMany({
      where: { branchId, deletedAt: null, kind: "NORMAL" }, // combo khai báo ở trang Combo
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { variants: { where: { deletedAt: null }, orderBy: { sortOrder: "asc" } } },
    }),
    prisma.category.findMany({ where: { branchId, deletedAt: null } }),
    prisma.station.findMany({ where: { branchId, deletedAt: null } }),
  ]);
  const cats = new Map(categories.map((c) => [c.id, c]));
  const st = new Map(stations.map((s) => [s.id, s.name]));
  return products.map((p) => {
    const c = cats.get(p.categoryId);
    const parent = c?.parentId ? cats.get(c.parentId) : null;
    return {
      code: p.code,
      name: p.name,
      category: c?.name ?? "",
      parent: parent?.name ?? "",
      unit: p.unit,
      price: p.price,
      byWeight: p.byWeight ? "Có" : "",
      tax: TAX_RATE_LABELS[p.taxRate],
      alcohol: p.alcoholTobacco ? "Có" : "",
      station: p.stationId ? (st.get(p.stationId) ?? "") : "",
      variants: p.variants.map((v) => `${v.name}:${v.price}`).join("; "),
      description: p.description ?? "",
      active: p.active ? "Có" : "Không",
    };
  });
}

export async function exportMenu(branchId: string): Promise<Buffer> {
  return menuWorkbook(await menuRows(branchId), false);
}

/** Xuất gộp thực đơn của nhiều chi nhánh (trang Món đang xem tất cả): mỗi dòng ghi thêm tên chi nhánh. */
export async function exportMenus(branches: { id: string; name: string }[]): Promise<Buffer> {
  const rows = await Promise.all(
    branches.map(async (b) => (await menuRows(b.id)).map((r) => ({ ...r, branch: b.name }))),
  );
  return menuWorkbook(rows.flat(), true);
}

async function menuWorkbook(rows: Record<string, string | number>[], merged: boolean) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Thực đơn");
  ws.columns = [...MENU_COLUMNS, ...(merged ? [BRANCH_COLUMN] : [])].map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));
  ws.getRow(1).font = { bold: true };
  for (const row of rows) ws.addRow(row);
  ws.getColumn("price").numFmt = "#,##0";
  const note = wb.addWorksheet("Hướng dẫn");
  note.columns = [{ width: 100 }];
  [
    "Mỗi dòng một món. Mã món trùng với món đã có thì cập nhật món đó, mã mới hoặc để trống thì thêm món mới.",
    "Nhóm chưa có sẽ tự tạo. Nhóm cha để trống nếu nhóm không thuộc nhóm nào.",
    "Giá bán là số đồng, không có dấu chấm phẩy cũng được (ví dụ 45000). Món theo cân là giá mỗi kg.",
    "Thuế suất: Theo cài đặt chung, 10%, 8%, 5%, 0% hoặc Không chịu thuế.",
    "Cỡ: ghi tên cỡ và giá, cách nhau dấu chấm phẩy, ví dụ: Nhỏ:45000; Lớn:65000.",
    "Cỡ trùng tên với cỡ đang có thì chỉ đổi giá, giữ giá riêng trong bảng giá và định lượng kho. Muốn đổi tên cỡ thì sửa ở trang Món; đổi tên trong file là bỏ cỡ cũ, thêm cỡ mới.",
    "Có một dòng lỗi thì không dòng nào được nhập; sửa theo thông báo rồi nhập lại.",
    "Combo khai báo ở trang Combo, không nhập bằng file này.",
    ...(merged
      ? [
          "File này gộp thực đơn của nhiều chi nhánh. Mỗi lần nhập là nhập vào một chi nhánh: chỉ các dòng ghi đúng tên chi nhánh đó ở cột Chi nhánh được nhập, dòng của chi nhánh khác được bỏ qua.",
        ]
      : []),
  ].forEach((t) => note.addRow([t]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface ImportError {
  row: number;
  message: string;
}

interface ParsedRow {
  row: number;
  code: string;
  name: string;
  category: string;
  parent: string | null;
  unit: string;
  price: number;
  byWeight: boolean;
  tax: TaxRateCodeValue;
  alcohol: boolean;
  stationId: string | null;
  variants: { name: string; price: number }[];
  description: string | null;
  active: boolean;
}

/** So tên cỡ món, tên chi nhánh: không phân biệt hoa thường, vẫn phân biệt dấu. */
const nameKey = (s: string) => s.normalize("NFC").trim().toLowerCase();

/**
 * Cỡ trùng tên thì sửa tại chỗ: bảng giá, định lượng kho và combo trỏ theo mã cỡ nên phải giữ mã. Mã SKU và
 * trạng thái ẩn của cỡ không có trong file nên giữ nguyên. Cỡ không còn trong file thì bỏ.
 */
async function saveVariants(tx: Tx, productId: string, sizes: ParsedRow["variants"]) {
  const left = await tx.productVariant.findMany({
    where: { productId, deletedAt: null },
    orderBy: { sortOrder: "asc" },
  });
  for (const [sortOrder, { name, price }] of sizes.entries()) {
    const at = left.findIndex((v) => nameKey(v.name) === nameKey(name));
    if (at < 0) await tx.productVariant.create({ data: { productId, name, price, sortOrder } });
    else {
      const [same] = left.splice(at, 1);
      await tx.productVariant.update({ where: { id: same.id }, data: { name, price, sortOrder } });
    }
  }
  if (left.length)
    await tx.productVariant.updateMany({
      where: { id: { in: left.map((v) => v.id) } },
      data: { deletedAt: new Date() },
    });
}

/** Đọc file, kiểm tra từng dòng. Trả về danh sách lỗi; không lỗi thì nhập trong một giao dịch. */
export async function importMenu(actor: AuditActor, file: ArrayBuffer, dryRun = false) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(file);
  } catch {
    throw badRequest(
      "Không đọc được file. Hãy dùng file .xlsx tải từ nút Tải file mẫu hoặc Xuất Excel.",
    );
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest("File không có trang tính nào");
  const header = (ws.getRow(1).values as ExcelJS.CellValue[]).map((v) => searchKey(cellText(v)));
  const colIndex = new Map<ColKey, number>();
  for (const c of MENU_COLUMNS) {
    const i = header.indexOf(searchKey(c.header));
    if (i > 0) colIndex.set(c.key, i);
  }
  for (const need of ["name", "category", "price"] as const) {
    if (!colIndex.has(need)) {
      const h = MENU_COLUMNS.find((c) => c.key === need)!.header;
      throw badRequest(`File thiếu cột "${h}". Dùng đúng file mẫu để nhập.`);
    }
  }
  const stations = await prisma.station.findMany({
    where: { branchId: actor.branchId, deletedAt: null },
  });
  const stationByName = new Map(stations.map((s) => [searchKey(s.name), s.id]));
  const branchCol = header.indexOf(searchKey(BRANCH_COLUMN.header));
  const branch =
    branchCol > 0
      ? await prisma.branch.findUniqueOrThrow({
          where: { id: actor.branchId },
          select: { name: true },
        })
      : null;
  const errors: ImportError[] = [];
  const rows: ParsedRow[] = [];
  const seenCodes = new Map<string, number>();
  let skipped = 0;

  ws.eachRow((r, rowNumber) => {
    if (rowNumber === 1) return;
    const get = (k: ColKey) => {
      const i = colIndex.get(k);
      return i ? cellText(r.getCell(i).value) : "";
    };
    const raw = MENU_COLUMNS.map((c) => get(c.key)).join("");
    if (!raw) return; // dòng trống
    const place = branch ? cellText(r.getCell(branchCol).value) : "";
    if (branch && place && nameKey(place) !== nameKey(branch.name)) {
      skipped++;
      return;
    }
    const err = (message: string) => errors.push({ row: rowNumber, message });
    const name = get("name");
    const category = get("category");
    const priceCell = colIndex.get("price") ? r.getCell(colIndex.get("price")!).value : null;
    const price = parsePrice(typeof priceCell === "number" ? priceCell : cellText(priceCell));
    const tax = taxFromText(get("tax"));
    const stationText = get("station");
    const stationId = stationText ? (stationByName.get(searchKey(stationText)) ?? null) : null;
    const code = get("code").toUpperCase();
    if (!name) err("Thiếu tên món");
    if (name.length > 150) err("Tên món dài quá 150 ký tự");
    if (!category) err("Thiếu nhóm");
    if (price === null) err(`Giá bán "${get("price")}" không phải số đồng nguyên`);
    if (!tax)
      err(
        `Thuế suất "${get("tax")}" không hợp lệ (Theo cài đặt chung, 10%, 8%, 5%, 0%, Không chịu thuế)`,
      );
    if (stationText && !stationId) err(`Không có khu chế biến "${stationText}"`);
    if (code) {
      if (!/^[A-Z0-9._-]{1,30}$/.test(code))
        err(`Mã món "${code}" chỉ gồm chữ không dấu, số, dấu chấm, gạch`);
      if (seenCodes.has(code)) err(`Mã món "${code}" trùng với dòng ${seenCodes.get(code)}`);
      seenCodes.set(code, rowNumber);
    }
    const variants: { name: string; price: number }[] = [];
    for (const part of get("variants")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)) {
      const [vn, vp] = part.split(":").map((s) => s.trim());
      const p = parsePrice(vp);
      if (!vn || p === null) err(`Cỡ "${part}" phải ghi dạng tên:giá, ví dụ Lớn:65000`);
      else variants.push({ name: vn, price: p });
    }
    const activeText = get("active");
    rows.push({
      row: rowNumber,
      code,
      name,
      category,
      parent: get("parent") || null,
      unit: get("unit") || (yes(get("byWeight")) ? "kg" : "phần"),
      price: price ?? 0,
      byWeight: yes(get("byWeight")),
      tax: tax ?? "DEFAULT",
      alcohol: yes(get("alcohol")),
      stationId,
      variants,
      description: get("description") || null,
      active: activeText ? yes(activeText) : true,
    });
  });

  if (rows.length === 0 && errors.length === 0)
    throw badRequest(
      skipped && branch
        ? `File không có món nào của ${branch.name}: cả ${skipped} dòng đều ghi chi nhánh khác`
        : "File không có dòng món nào",
    );
  if (errors.length > 0 || dryRun)
    return { imported: 0, created: 0, updated: 0, rows: rows.length, skipped, errors };

  const result = await transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    for (const r of rows) {
      const categoryId = await ensureCategoryPath(tx, actor.branchId, r.category, r.parent);
      const existing = r.code
        ? await tx.product.findFirst({
            where: { branchId: actor.branchId, code: r.code, deletedAt: null },
          })
        : null;
      const data = {
        name: r.name,
        categoryId,
        unit: r.byWeight ? "kg" : r.unit,
        price: r.price,
        byWeight: r.byWeight,
        taxRate: r.tax,
        alcoholTobacco: r.alcohol,
        stationId: r.stationId,
        description: r.description,
        active: r.active,
      };
      let productId: string;
      if (existing) {
        if (existing.kind === "COMBO")
          throw badRequest(`Dòng ${r.row}: mã ${r.code} là combo, không sửa bằng file`);
        await tx.product.update({ where: { id: existing.id }, data });
        productId = existing.id;
        updated++;
      } else {
        let code = r.code;
        if (!code) {
          const n = await tx.$queryRaw<
            { c: bigint }[]
          >`SELECT COUNT(*) AS c FROM products WHERE branch_id = ${actor.branchId}`;
          let i = Number(n[0].c) + 1;
          for (;;) {
            code = `M${String(i).padStart(3, "0")}`;
            if (!(await tx.product.findFirst({ where: { branchId: actor.branchId, code } }))) break;
            i++;
          }
        }
        productId = (
          await tx.product.create({
            data: { ...data, code, branchId: actor.branchId, sortOrder: r.row },
          })
        ).id;
        created++;
      }
      if (r.variants.length) await saveVariants(tx, productId, r.variants);
    }
    await writeAudit(tx, actor, {
      action: "menu.import",
      entityType: "product",
      entityLabel: `Nhập thực đơn từ Excel`,
      after: { them_moi: created, cap_nhat: updated },
    });
    return { created, updated };
  });
  return {
    imported: result.created + result.updated,
    ...result,
    rows: rows.length,
    skipped,
    errors: [] as ImportError[],
  };
}
