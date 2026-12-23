import "server-only";
import ExcelJS from "exceljs";
import { prisma, transaction } from "@/lib/db";
import { badRequest, conflict } from "@/lib/errors";
import type { AuditActor } from "@/modules/audit/audit";
import { profileSchema, profiles, saveCustomer } from "./profiles";
import { managePromo, codesSchema } from "./promotions";
const cols = [
  "Tên khách",
  "Số điện thoại",
  "Ngày sinh (YYYY-MM-DD)",
  "Giới tính",
  "Email",
  "Địa chỉ",
  "Ghi chú",
  "Công ty",
  "Mã số thuế",
  "Tổng chi",
  "Điểm",
  "Công nợ",
  "Lần cuối",
  "Điểm chờ thu hồi",
  // Đứng cuối để các cột nhập ở trên không đổi chỗ
  "Chi nhánh",
];
export async function workbook(branches: { id: string; name: string }[]) {
  const wb = new ExcelJS.Workbook(),
    sheet = wb.addWorksheet("Khách hàng", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = cols.map((header) => ({ header, width: 25 }));
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF08513B" } };
  sheet.getColumn(2).numFmt = "@";
  for (const branch of branches)
    for (const c of await profiles(prisma, branch.id))
      sheet.addRow([
        c.name,
        c.phone,
        c.birthday,
        c.gender,
        c.email,
        c.address,
        c.note,
        c.company,
        c.taxCode,
        c.spend,
        c.points,
        c.debt,
        c.last,
        c.pointsToRecover,
        branch.name,
      ]);
  return wb.xlsx.writeBuffer();
}
export async function importExcel(actor: AuditActor, file: ArrayBuffer, promotionId?: string) {
  if (file.byteLength > 5_000_000) throw badRequest("Tệp lớn hơn 5 MB");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(file);
  } catch {
    throw badRequest("Cần tệp Excel .xlsx");
  }
  const sheet = wb.worksheets[0];
  if (!sheet || sheet.rowCount < 2 || sheet.rowCount > 5001)
    throw badRequest("Cần tiêu đề và từ 1 đến 5.000 dòng dữ liệu");
  const rows: string[][] = [];
  for (let n = 2; n <= sheet.rowCount; n++) {
    const r = sheet.getRow(n);
    if (!r.hasValues) continue;
    rows.push(
      cols.map((_, i) => {
        const c = r.getCell(i + 1);
        return c.value instanceof Date ? c.value.toISOString().slice(0, 10) : c.text.trim();
      }),
    );
  }
  if (!rows.length) throw badRequest("Tệp trống");
  if (promotionId)
    return managePromo(actor, {
      action: "codes",
      id: promotionId,
      codes: codesSchema.parse({ manual: rows.map((r) => r[0]) }),
    });
  const seen = new Set<string>();
  const inputs = rows.map(
    ([name, phone, birthday, gender, email, address, note, company, taxCode], i) => {
      const c = profileSchema.safeParse({
        name,
        phone,
        birthday,
        gender,
        email,
        address,
        note,
        company,
        taxCode,
      });
      if (!c.success)
        throw badRequest("Dòng " + (i + 2) + " không hợp lệ. " + c.error.issues[0].message);
      if (seen.has(c.data.phone)) throw conflict("Trùng số điện thoại trong tệp " + c.data.phone);
      seen.add(c.data.phone);
      return c.data;
    },
  );
  const dup = await prisma.customer.findFirst({
    where: { branchId: actor.branchId, phone: { in: [...seen] } },
  });
  if (dup) throw conflict("Số điện thoại đã có trong danh sách " + dup.phone);
  return transaction(
    async (tx) => {
      for (const input of inputs) await saveCustomer(tx, actor, input);
      return { count: inputs.length };
    },
    { timeout: 120000 },
  );
}
