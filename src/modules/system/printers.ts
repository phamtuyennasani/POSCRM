import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";

// Máy in và khu chế biến (một phần 1A.3.1, 1A.3.2; cần sớm để in thử ở 0.9.4).

export const PRINTER_PURPOSES = [
  { value: "receipt", label: "Hóa đơn, tạm tính" },
  { value: "kitchen", label: "Phiếu bếp" },
  { value: "label", label: "Tem dán ly" },
] as const;

export const printerSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên máy in").max(100),
  host: z
    .string()
    .trim()
    .min(1, "Chưa nhập địa chỉ")
    .max(100)
    .regex(/^(file|[a-zA-Z0-9.-]+)$/, "Địa chỉ IP dạng 192.168.1.50, hoặc ghi file để in ra ảnh"),
  port: z.coerce.number().int().min(0).max(65535).default(9100),
  paperWidth: z.union([z.literal(58), z.literal(80)]).default(80),
  purposes: z.array(z.enum(["receipt", "kitchen", "label"])).default([]),
  active: z.boolean().default(true),
});

export const stationSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên khu").max(100),
  printerId: z.string().length(26).nullable(),
  backupPrinterId: z.string().length(26).nullable(),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});

export async function listPrintersAndStations(branchId: string) {
  const [printers, stations] = await Promise.all([
    prisma.printer.findMany({
      where: { branchId, deletedAt: null },
      orderBy: { createdAt: "asc" },
    }),
    prisma.station.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  return { printers, stations };
}

export async function savePrinter(
  actor: AuditActor,
  id: string | null,
  input: z.infer<typeof printerSchema>,
) {
  if (id) {
    const before = await prisma.printer.findFirst({
      where: { id, branchId: actor.branchId, deletedAt: null },
    });
    if (!before) throw notFound("Không tìm thấy máy in");
    const p = await prisma.printer.update({
      where: { id },
      data: { ...input, port: input.host === "file" ? 0 : input.port },
    });
    await writeAudit(prisma, actor, {
      action: "printer.save",
      entityType: "printer",
      entityId: id,
      entityLabel: p.name,
      before: {
        dia_chi: `${before.host}:${before.port}`,
        kho: before.paperWidth,
        dang_dung: before.active,
      },
      after: { dia_chi: `${p.host}:${p.port}`, kho: p.paperWidth, dang_dung: p.active },
    });
    return p;
  }
  const p = await prisma.printer.create({
    data: { ...input, port: input.host === "file" ? 0 : input.port, branchId: actor.branchId },
  });
  await writeAudit(prisma, actor, {
    action: "printer.save",
    entityType: "printer",
    entityId: p.id,
    entityLabel: p.name,
    after: { dia_chi: `${p.host}:${p.port}`, kho: p.paperWidth },
  });
  return p;
}

export async function saveStation(
  actor: AuditActor,
  id: string | null,
  input: z.infer<typeof stationSchema>,
) {
  for (const pid of [input.printerId, input.backupPrinterId]) {
    if (
      pid &&
      !(await prisma.printer.findFirst({
        where: { id: pid, branchId: actor.branchId, deletedAt: null },
      }))
    ) {
      throw notFound("Máy in không tồn tại");
    }
  }
  if (id) {
    const before = await prisma.station.findFirst({
      where: { id, branchId: actor.branchId, deletedAt: null },
    });
    if (!before) throw notFound("Không tìm thấy khu chế biến");
    const s = await prisma.station.update({ where: { id }, data: input });
    await writeAudit(prisma, actor, {
      action: "station.save",
      entityType: "station",
      entityId: id,
      entityLabel: s.name,
      before: { ten: before.name, may_in: before.printerId, du_phong: before.backupPrinterId },
      after: { ten: s.name, may_in: s.printerId, du_phong: s.backupPrinterId },
    });
    return s;
  }
  const s = await prisma.station.create({ data: { ...input, branchId: actor.branchId } });
  await writeAudit(prisma, actor, {
    action: "station.save",
    entityType: "station",
    entityId: s.id,
    entityLabel: s.name,
  });
  return s;
}
