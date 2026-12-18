import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { notFound, ruleViolation } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import type { ChannelView } from "./shared";

// Kênh bán (2.6.1, quyết định 70): "Tại quán", "Mang về" phần mềm tự tạo; quán thêm kênh cho từng app
// giao đồ ăn kèm % chiết khấu và phí mỗi đơn; đơn app chụp lại hai số này lúc nhập (2.7.3).

type Db = Tx | typeof prisma;

const SYSTEM = [
  { systemKey: "DINE_IN", kind: "DINE_IN", name: "Tại quán", sortOrder: 1 },
  { systemKey: "TAKEAWAY", kind: "TAKEAWAY", name: "Mang về", sortOrder: 2 },
] as const;

export const channelSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên kênh").max(100),
  commissionBp: z.number().int().min(0).max(10000, "Chiết khấu tối đa 100%").default(0),
  feePerOrder: z.number().int().min(0).max(100_000_000).default(0),
  active: z.boolean().default(true),
});

/** Các kênh của chi nhánh, tạo hai kênh có sẵn khi còn thiếu. */
export async function listChannels(branchId: string, db: Db = prisma): Promise<ChannelView[]> {
  const read = () =>
    db.salesChannel.findMany({
      where: { branchId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  let rows = await read();
  const missing = SYSTEM.filter((s) => !rows.some((r) => r.systemKey === s.systemKey));
  if (missing.length) {
    await db.salesChannel.createMany({
      data: missing.map((m) => ({ ...m, branchId })),
      skipDuplicates: true,
    });
    rows = await read();
  }
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    commissionBp: r.commissionBp,
    feePerOrder: r.feePerOrder,
    active: r.active,
    system: r.systemKey !== null,
  }));
}

/** Kênh của đơn: đơn ghi kênh riêng (đơn app, 2.7) thì lấy kênh đó, không thì theo loại đơn. */
export function channelOfOrder(
  channels: ChannelView[],
  order: { type: string; channelId: string | null },
): ChannelView | null {
  if (order.channelId) return channels.find((c) => c.id === order.channelId) ?? null;
  return channels.find((c) => c.system && c.kind === order.type) ?? null;
}

const auditView = (c: z.infer<typeof channelSchema>) => ({
  ten: c.name,
  chiet_khau: `${c.commissionBp / 100}%`,
  phi_moi_don: c.feePerOrder,
  dang_dung: c.active,
});

export async function saveChannel(
  actor: AuditActor,
  id: string | null,
  raw: z.input<typeof channelSchema>,
) {
  const input = channelSchema.parse(raw);
  return transaction(async (tx) => {
    const before = id
      ? await tx.salesChannel.findFirst({
          where: { id, branchId: actor.branchId, deletedAt: null },
        })
      : null;
    if (id && !before) throw notFound("Không tìm thấy kênh bán");
    if (before?.systemKey && (!input.active || input.commissionBp || input.feePerOrder))
      throw ruleViolation(`Kênh "${before.name}" có sẵn: chỉ đổi được tên`);
    const last = await tx.salesChannel.aggregate({
      where: { branchId: actor.branchId },
      _max: { sortOrder: true },
    });
    const row = before
      ? await tx.salesChannel.update({ where: { id: before.id }, data: input })
      : await tx.salesChannel.create({
          data: {
            ...input,
            branchId: actor.branchId,
            kind: "APP",
            sortOrder: Math.max(last._max.sortOrder ?? 0, SYSTEM.length) + 1,
          },
        });
    await writeAudit(tx, actor, {
      action: "channel.save",
      entityType: "sales_channel",
      entityId: row.id,
      entityLabel: `Kênh ${row.name}`,
      before: before ? auditView(before) : null,
      after: auditView(row),
    });
    return { id: row.id };
  });
}

/** Xóa kênh app. Kênh còn nằm trong phạm vi một bảng giá thì sửa bảng giá trước. */
export async function deleteChannel(actor: AuditActor, id: string) {
  return transaction(async (tx) => {
    const row = await tx.salesChannel.findFirst({
      where: { id, branchId: actor.branchId, deletedAt: null },
    });
    if (!row) throw notFound("Không tìm thấy kênh bán");
    if (row.systemKey) throw ruleViolation(`Kênh "${row.name}" có sẵn, không xóa được`);
    const lists = await tx.priceList.findMany({
      where: { branchId: actor.branchId, deletedAt: null },
    });
    const using = lists.filter((l) => (l.channelIds as string[]).includes(id));
    if (using.length)
      throw ruleViolation(
        `Kênh đang dùng ở bảng giá ${using.map((l) => `"${l.name}"`).join(", ")}. Sửa bảng giá trước.`,
      );
    // Còn đơn đang bán hoặc còn tiền chưa nhận thì giữ kênh; ngừng dùng thì tắt "Đang dùng" (2.7)
    const open = await tx.order.count({ where: { channelId: id, status: "OPEN" } });
    if (open) throw ruleViolation(`Kênh còn ${open} đơn đang mở. Thu tiền hoặc hủy đơn trước.`);
    const unpaid = await tx.appReceivable.count({ where: { channelId: id, receiptId: null } });
    if (unpaid)
      throw ruleViolation(
        `Kênh còn ${unpaid} đơn chưa nhận tiền từ app. Đánh dấu đã nhận ở Đối soát app, hoặc chỉ tắt "Đang dùng".`,
      );
    await tx.salesChannel.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
    await writeAudit(tx, actor, {
      action: "channel.delete",
      entityType: "sales_channel",
      entityId: id,
      entityLabel: `Kênh ${row.name}`,
      before: auditView(row),
    });
    return { ok: true };
  });
}
