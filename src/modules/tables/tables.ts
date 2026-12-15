import "server-only";
import ExcelJS from "exceljs";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { searchKey } from "@/lib/text";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";

// Khu vực và bàn (1A.2): thêm, sửa, sắp xếp, ngừng dùng, thêm hàng loạt, nhập và xuất Excel.

const id = z.string().length(26);

export const areaSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên khu vực").max(100),
  active: z.boolean().default(true),
});

export const tableSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên bàn").max(50),
  areaId: id,
  seats: z.number().int().min(1).max(100).default(4),
  active: z.boolean().default(true),
});

export const bulkTablesSchema = z.object({
  areaId: id,
  prefix: z.string().max(30).default("Bàn "),
  start: z.number().int().min(0).max(9999),
  count: z.number().int().min(1).max(200),
  seats: z.number().int().min(1).max(100).default(4),
});

export async function listAreasAndTables(branchId: string) {
  const [areas, tables, open] = await Promise.all([
    prisma.area.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.diningTable.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    tablesInUse(branchId),
  ]);
  return {
    areas: areas.map((a) => ({
      id: a.id,
      name: a.name,
      active: a.active,
      sortOrder: a.sortOrder,
      tableCount: tables.filter((t) => t.areaId === a.id).length,
    })),
    tables: tables.map((t) => ({
      id: t.id,
      name: t.name,
      areaId: t.areaId,
      seats: t.seats,
      active: t.active,
      sortOrder: t.sortOrder,
      inUse: open.has(t.id),
    })),
  };
}

/** Bàn đang có đơn mở (dùng để chặn ngừng dùng bàn đang có khách). */
async function tablesInUse(branchId: string): Promise<Set<string>> {
  const rows = await prisma.orderTable.findMany({
    where: { order: { branchId, status: "OPEN" }, releasedAt: null },
    select: { tableId: true },
  });
  return new Set(rows.map((r) => r.tableId));
}

export async function saveArea(
  actor: AuditActor,
  areaId: string | null,
  input: z.infer<typeof areaSchema>,
) {
  return transaction(async (tx) => {
    let a;
    if (areaId) {
      const before = await tx.area.findFirst({
        where: { id: areaId, branchId: actor.branchId, deletedAt: null },
      });
      if (!before) throw notFound("Không tìm thấy khu vực");
      a = await tx.area.update({ where: { id: areaId }, data: input });
    } else {
      const last = await tx.area.aggregate({
        where: { branchId: actor.branchId },
        _max: { sortOrder: true },
      });
      a = await tx.area.create({
        data: { ...input, branchId: actor.branchId, sortOrder: (last._max.sortOrder ?? 0) + 1 },
      });
    }
    await writeAudit(tx, actor, {
      action: "area.save",
      entityType: "area",
      entityId: a.id,
      entityLabel: `Khu vực ${a.name}`,
      after: { ten: a.name, dang_dung: a.active },
    });
    return a;
  });
}

async function checkTableName(branchId: string, name: string, selfId: string | null) {
  const dup = await prisma.diningTable.findFirst({
    where: { branchId, name, deletedAt: null, ...(selfId ? { NOT: { id: selfId } } : {}) },
  });
  if (dup) throw conflict(`Đã có bàn tên "${name}"`);
}

export async function saveTable(
  actor: AuditActor,
  tableId: string | null,
  input: z.infer<typeof tableSchema>,
) {
  const area = await prisma.area.findFirst({
    where: { id: input.areaId, branchId: actor.branchId, deletedAt: null },
  });
  if (!area) throw badRequest("Không tìm thấy khu vực");
  await checkTableName(actor.branchId, input.name, tableId);
  if (tableId && !input.active && (await tablesInUse(actor.branchId)).has(tableId)) {
    throw conflict("Bàn đang có khách, thanh toán hoặc chuyển bàn trước khi ngừng dùng");
  }
  return transaction(async (tx) => {
    let t;
    if (tableId) {
      const before = await tx.diningTable.findFirst({
        where: { id: tableId, branchId: actor.branchId, deletedAt: null },
      });
      if (!before) throw notFound("Không tìm thấy bàn");
      t = await tx.diningTable.update({ where: { id: tableId }, data: input });
    } else {
      const last = await tx.diningTable.aggregate({
        where: { branchId: actor.branchId, areaId: input.areaId },
        _max: { sortOrder: true },
      });
      t = await tx.diningTable.create({
        data: { ...input, branchId: actor.branchId, sortOrder: (last._max.sortOrder ?? 0) + 1 },
      });
    }
    await writeAudit(tx, actor, {
      action: "table.save",
      entityType: "table",
      entityId: t.id,
      entityLabel: t.name,
      after: { ten: t.name, khu_vuc: area.name, so_ghe: t.seats, dang_dung: t.active },
    });
    return t;
  });
}

/** Xóa bàn: chỉ khi chưa từng có đơn (bàn đã có doanh thu thì chỉ ngừng dùng được). */
export async function deleteTable(actor: AuditActor, tableId: string) {
  const t = await prisma.diningTable.findFirst({
    where: { id: tableId, branchId: actor.branchId, deletedAt: null },
  });
  if (!t) throw notFound("Không tìm thấy bàn");
  const used = await prisma.orderTable.count({ where: { tableId } });
  if (used > 0) throw conflict("Bàn đã có đơn hàng nên không xóa được, chỉ ngừng dùng được");
  await transaction(async (tx) => {
    await tx.diningTable.update({
      where: { id: tableId },
      data: { deletedAt: new Date(), active: false },
    });
    await writeAudit(tx, actor, {
      action: "table.delete",
      entityType: "table",
      entityId: tableId,
      entityLabel: t.name,
    });
  });
}

export async function reorder(actor: AuditActor, kind: "area" | "table", ids: string[]) {
  await transaction(async (tx) => {
    for (const [i, rid] of ids.entries()) {
      if (kind === "area")
        await tx.area.updateMany({
          where: { id: rid, branchId: actor.branchId },
          data: { sortOrder: i + 1 },
        });
      else
        await tx.diningTable.updateMany({
          where: { id: rid, branchId: actor.branchId },
          data: { sortOrder: i + 1 },
        });
    }
  });
}

/** Thêm bàn hàng loạt: "Bàn " + số bắt đầu, ví dụ Bàn 1 đến Bàn 12 (1A.2.4). */
export async function bulkCreateTables(actor: AuditActor, input: z.infer<typeof bulkTablesSchema>) {
  const area = await prisma.area.findFirst({
    where: { id: input.areaId, branchId: actor.branchId, deletedAt: null },
  });
  if (!area) throw badRequest("Không tìm thấy khu vực");
  const names = Array.from({ length: input.count }, (_, i) =>
    `${input.prefix}${input.start + i}`.trim(),
  );
  const dup = await prisma.diningTable.findMany({
    where: { branchId: actor.branchId, deletedAt: null, name: { in: names } },
    select: { name: true },
  });
  if (dup.length) throw conflict(`Đã có bàn: ${dup.map((d) => d.name).join(", ")}`);
  return transaction(async (tx) => {
    const last = await tx.diningTable.aggregate({
      where: { branchId: actor.branchId, areaId: input.areaId },
      _max: { sortOrder: true },
    });
    let order = last._max.sortOrder ?? 0;
    await tx.diningTable.createMany({
      data: names.map((name) => ({
        branchId: actor.branchId,
        areaId: input.areaId,
        name,
        seats: input.seats,
        sortOrder: ++order,
      })),
    });
    await writeAudit(tx, actor, {
      action: "table.bulk_create",
      entityType: "table",
      entityLabel: `${names.length} bàn ở ${area.name}`,
      after: { ban: `${names[0]} đến ${names[names.length - 1]}` },
    });
    return { count: names.length };
  });
}

export const TABLE_HEADERS = ["Khu vực", "Tên bàn", "Số ghế", "Đang dùng"];

/** Các dòng bàn theo đúng cột của file nhập (dùng cho xuất bàn và xuất toàn bộ dữ liệu). */
export async function tableRows(branchId: string): Promise<(string | number)[][]> {
  const { areas, tables } = await listAreasAndTables(branchId);
  const areaName = new Map(areas.map((a) => [a.id, a.name]));
  return tables.map((t) => [
    areaName.get(t.areaId) ?? "",
    t.name,
    t.seats,
    t.active ? "Có" : "Không",
  ]);
}

export async function exportTables(branchId: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Bàn");
  ws.columns = [{ width: 20 }, { width: 16 }, { width: 10 }, { width: 12 }];
  ws.addRow(TABLE_HEADERS).font = { bold: true };
  for (const r of await tableRows(branchId)) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function importTables(actor: AuditActor, file: ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(file);
  } catch {
    throw badRequest("Không đọc được file .xlsx");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest("File không có trang tính nào");
  const errors: { row: number; message: string }[] = [];
  const rows: { area: string; name: string; seats: number; active: boolean }[] = [];
  const seen = new Map<string, number>();
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const v = (i: number) => String(r.getCell(i).text ?? "").trim();
    if (!v(1) && !v(2)) return;
    const seats = Number(v(3) || 4);
    if (!v(1)) errors.push({ row: n, message: "Thiếu khu vực" });
    if (!v(2)) errors.push({ row: n, message: "Thiếu tên bàn" });
    if (!Number.isInteger(seats) || seats < 1)
      errors.push({ row: n, message: `Số ghế "${v(3)}" không hợp lệ` });
    const key = searchKey(v(2));
    if (seen.has(key)) errors.push({ row: n, message: `Tên bàn trùng với dòng ${seen.get(key)}` });
    seen.set(key, n);
    rows.push({
      area: v(1),
      name: v(2),
      seats,
      active: v(4) ? ["co", "x", "1"].includes(searchKey(v(4))) : true,
    });
  });
  if (errors.length) return { imported: 0, errors };
  if (rows.length === 0) throw badRequest("File không có dòng bàn nào");
  await transaction(async (tx) => {
    const areaIds = new Map<string, string>();
    for (const r of rows) {
      let areaId = areaIds.get(r.area);
      if (!areaId) {
        const a =
          (await tx.area.findFirst({
            where: { branchId: actor.branchId, name: r.area, deletedAt: null },
          })) ?? (await tx.area.create({ data: { branchId: actor.branchId, name: r.area } }));
        areaId = a.id;
        areaIds.set(r.area, areaId);
      }
      const existing = await tx.diningTable.findFirst({
        where: { branchId: actor.branchId, name: r.name, deletedAt: null },
      });
      if (existing)
        await tx.diningTable.update({
          where: { id: existing.id },
          data: { areaId, seats: r.seats, active: r.active },
        });
      else
        await tx.diningTable.create({
          data: {
            branchId: actor.branchId,
            areaId,
            name: r.name,
            seats: r.seats,
            active: r.active,
          },
        });
    }
    await writeAudit(tx, actor, {
      action: "table.import",
      entityType: "table",
      entityLabel: `Nhập ${rows.length} bàn từ Excel`,
    });
  });
  return { imported: rows.length, errors };
}
