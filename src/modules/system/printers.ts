import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";

// Máy in và khu chế biến (1A.3.1, 1A.3.2, 1A.3.3).

export const PRINTER_PURPOSES = [
  { value: "receipt", label: "Hóa đơn, tạm tính" },
  { value: "kitchen", label: "Phiếu bếp" },
  { value: "label", label: "Tem dán ly" },
] as const;

const id = z.string().length(26);

export const printerSchema = z
  .object({
    name: z.string().trim().min(1, "Chưa nhập tên máy in").max(100),
    // Cách nối (8B.1): máy chủ gửi thẳng, hoặc qua trạm in của chi nhánh
    via: z.enum(["server", "agent"]).default("server"),
    agentId: id.nullable().default(null),
    windowsName: z.string().trim().max(255).nullable().default(null),
    host: z
      .string()
      .trim()
      .max(100)
      .regex(/^[a-zA-Z0-9.-]*$/, "Địa chỉ IP dạng 192.168.1.50, hoặc ghi file để in ra ảnh")
      .default(""),
    port: z.coerce.number().int().min(0).max(65535).default(9100),
    paperWidth: z.union([z.literal(58), z.literal(80)]).default(80),
    purposes: z.array(z.enum(["receipt", "kitchen", "label"])).default([]),
    active: z.boolean().default(true),
  })
  .superRefine((p, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (p.via === "agent") {
      if (!p.agentId) issue("agentId", "Chưa chọn trạm in");
      if (!p.windowsName && (!p.host || p.host === "file"))
        issue("host", "Chọn máy in trạm tìm thấy hoặc nhập địa chỉ IP");
    } else if (!p.host) issue("host", "Chưa nhập địa chỉ");
  })
  .transform((p) =>
    p.via === "agent"
      ? p.windowsName
        ? { ...p, host: "", port: 0 }
        : p
      : { ...p, agentId: null, windowsName: null, port: p.host === "file" ? 0 : p.port },
  );

export const stationSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên khu").max(100),
  printerId: id.nullable(),
  backupPrinterId: id.nullable(),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
  // Tùy chọn in bếp (1A.3.3)
  copies: z.number().int().min(1, "Ít nhất 1 bản").max(5, "Tối đa 5 bản").default(1),
  oneItemPerTicket: z.boolean().default(false),
  // Nhóm món về khu này (1A.3.1). Không gửi thì giữ nguyên cách gán hiện tại.
  categoryIds: z.array(id).max(500).optional(),
});

export async function listPrintersAndStations(branchId: string) {
  const [printers, stations] = await Promise.all([
    prisma.printer.findMany({
      where: { branchId, deletedAt: null },
      include: { agent: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.station.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  return { printers, stations };
}

/**
 * Trang khu chế biến (1A.3.1): mỗi khu có nhóm món nào, bao nhiêu món gán riêng;
 * món nào chưa về khu nào thì không ra phiếu bếp.
 */
export async function stationsOverview(branchId: string) {
  const [{ printers, stations }, categories, products] = await Promise.all([
    listPrintersAndStations(branchId),
    prisma.category.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, parentId: true, stationId: true, active: true },
    }),
    prisma.product.findMany({
      where: { branchId, deletedAt: null, active: true, kind: { not: "COMBO" } },
      select: { id: true, stationId: true, categoryId: true },
    }),
  ]);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const resolve = (p: { stationId: string | null; categoryId: string }) => {
    if (p.stationId) return p.stationId;
    let cur: string | null = p.categoryId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const c = catMap.get(cur);
      if (!c) break;
      if (c.stationId) return c.stationId;
      cur = c.parentId;
    }
    return null;
  };
  const resolved = products.map((p) => ({ ...p, station: resolve(p) }));
  return {
    printers,
    stations: stations.map((s) => ({
      ...s,
      categoryIds: categories.filter((c) => c.stationId === s.id).map((c) => c.id),
      directProductCount: products.filter((p) => p.stationId === s.id).length,
      productCount: resolved.filter((p) => p.station === s.id).length,
    })),
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      parentId: c.parentId,
      stationId: c.stationId,
      active: c.active,
    })),
    unassignedCount: resolved.filter((p) => !p.station).length,
  };
}

/** Địa chỉ ghi trong nhật ký, ví dụ "192.168.1.50:9100" hoặc "Trạm quầy · XP-80C". */
function address(p: {
  host: string;
  port: number;
  windowsName: string | null;
  agent?: { name: string } | null;
}) {
  const at = p.windowsName ?? `${p.host}:${p.port}`;
  return p.agent ? `${p.agent.name} · ${at}` : at;
}

export async function savePrinter(
  actor: AuditActor,
  id: string | null,
  raw: z.input<typeof printerSchema>,
) {
  const input = printerSchema.parse(raw);
  if (
    input.agentId &&
    !(await prisma.printAgent.findFirst({
      where: { id: input.agentId, branchId: actor.branchId, deletedAt: null },
    }))
  )
    throw notFound("Trạm in không tồn tại");
  if (id) {
    const before = await prisma.printer.findFirst({
      where: { id, branchId: actor.branchId, deletedAt: null },
      include: { agent: true },
    });
    if (!before) throw notFound("Không tìm thấy máy in");
    // Đổi cách nối thì lỗi cũ không còn nói lên điều gì.
    const moved = (["via", "agentId", "windowsName", "host", "port"] as const).some(
      (k) => before[k] !== input[k],
    );
    const p = await prisma.printer.update({
      where: { id },
      data: { ...input, ...(moved ? { lastStatus: null, lastError: null } : {}) },
      include: { agent: true },
    });
    await writeAudit(prisma, actor, {
      action: "printer.save",
      entityType: "printer",
      entityId: id,
      entityLabel: p.name,
      before: {
        dia_chi: address(before),
        kho: before.paperWidth,
        dang_dung: before.active,
      },
      after: { dia_chi: address(p), kho: p.paperWidth, dang_dung: p.active },
    });
    return p;
  }
  const p = await prisma.printer.create({
    data: { ...input, branchId: actor.branchId },
    include: { agent: true },
  });
  await writeAudit(prisma, actor, {
    action: "printer.save",
    entityType: "printer",
    entityId: p.id,
    entityLabel: p.name,
    after: { dia_chi: address(p), kho: p.paperWidth },
  });
  return p;
}

export async function saveStation(
  actor: AuditActor,
  id: string | null,
  raw: z.input<typeof stationSchema>,
) {
  const { categoryIds, ...input } = stationSchema.parse(raw);
  if (input.backupPrinterId && input.backupPrinterId === input.printerId)
    throw badRequest("Máy in dự phòng phải khác máy in chính");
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
  if (categoryIds?.length) {
    const found = await prisma.category.count({
      where: { id: { in: categoryIds }, branchId: actor.branchId, deletedAt: null },
    });
    if (found !== new Set(categoryIds).size) throw notFound("Có nhóm món không tồn tại");
  }
  const before = id
    ? await prisma.station.findFirst({ where: { id, branchId: actor.branchId, deletedAt: null } })
    : null;
  if (id && !before) throw notFound("Không tìm thấy khu chế biến");

  return transaction(async (tx) => {
    const s = id
      ? await tx.station.update({ where: { id }, data: input })
      : await tx.station.create({ data: { ...input, branchId: actor.branchId } });
    let groups: { them: number; bo: number } | null = null;
    if (categoryIds) {
      const current = await tx.category.findMany({
        where: { branchId: actor.branchId, stationId: s.id, deletedAt: null },
        select: { id: true },
      });
      const want = new Set(categoryIds);
      const removed = current.filter((c) => !want.has(c.id)).map((c) => c.id);
      const added = categoryIds.filter((cid) => !current.some((c) => c.id === cid));
      if (removed.length)
        await tx.category.updateMany({ where: { id: { in: removed } }, data: { stationId: null } });
      if (added.length)
        await tx.category.updateMany({ where: { id: { in: added } }, data: { stationId: s.id } });
      if (removed.length || added.length) groups = { them: added.length, bo: removed.length };
    }
    await writeAudit(tx, actor, {
      action: "station.save",
      entityType: "station",
      entityId: s.id,
      entityLabel: s.name,
      before: before
        ? {
            ten: before.name,
            may_in: before.printerId,
            du_phong: before.backupPrinterId,
            so_ban: before.copies,
            moi_mon_mot_phieu: before.oneItemPerTicket,
          }
        : undefined,
      after: {
        ten: s.name,
        may_in: s.printerId,
        du_phong: s.backupPrinterId,
        so_ban: s.copies,
        moi_mon_mot_phieu: s.oneItemPerTicket,
        ...(groups ? { nhom_them: groups.them, nhom_bo: groups.bo } : {}),
      },
    });
    return s;
  });
}
