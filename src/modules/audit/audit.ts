import "server-only";
import type { Tx } from "@/lib/db";
import { prisma } from "@/lib/db";

// Nhật ký thao tác (0.4.1): ai, lúc nào, thiết bị, đối tượng, trước, sau, lý do, người duyệt.
// Chỉ ghi thêm, không có hàm sửa hay xóa.

export interface AuditActor {
  branchId: string;
  userId: string | null;
  userName: string | null;
  deviceName?: string | null;
  ip?: string | null;
}

export interface AuditEntry {
  action: string;
  entityType?: string;
  entityId?: string;
  entityLabel?: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  approvedBy?: { id: string; name: string } | null;
  sensitive?: boolean;
}

/** Các thao tác luôn được đánh dấu "nhạy cảm" để lọc nhanh trên trang nhật ký. */
const SENSITIVE_PREFIXES = [
  "auth.login_failed",
  "auth.locked",
  "role.",
  "user.",
  "settings.",
  "order.item_void",
  "order.discount",
  "order.item_discount",
  "order.price_edit",
  "order.cancel",
  "payment.refund",
  "payment.void",
  "cash.drawer_open",
  "cash.void",
];

export function isSensitive(action: string): boolean {
  return SENSITIVE_PREFIXES.some((p) => action.startsWith(p));
}

export async function writeAudit(db: Tx | typeof prisma, actor: AuditActor, entry: AuditEntry) {
  return db.auditLog.create({
    data: {
      branchId: actor.branchId,
      userId: actor.userId,
      userName: actor.userName,
      deviceName: actor.deviceName ?? null,
      ip: actor.ip ?? null,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      entityLabel: entry.entityLabel ?? null,
      before: (entry.before ?? undefined) as never,
      after: (entry.after ?? undefined) as never,
      reason: entry.reason ?? null,
      approvedById: entry.approvedBy?.id ?? null,
      approvedByName: entry.approvedBy?.name ?? null,
      sensitive: entry.sensitive ?? isSensitive(entry.action),
    },
  });
}
