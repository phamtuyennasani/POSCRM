import "server-only";
import type { OrderItem } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { forbidden } from "@/lib/errors";
import { getSetting } from "@/modules/settings/settings";
import type { TicketContent } from "@/modules/printing/docs";

export async function requireKitchenScreen(branchId: string, db?: Tx) {
  if (!(await getSetting(branchId, "kitchen.screenEnabled", db))) {
    throw forbidden("Màn hình bếp đã tắt tại chi nhánh này.");
  }
}

// Phiếu cũ chưa có cờ này vẫn lên màn bếp. Không phát lại phiếu giấy khi bật màn hình.
export function onKitchenScreen(lines: unknown) {
  return (lines as TicketContent | null)?.screenEnabled !== false;
}

type Line = Pick<OrderItem, "id" | "parentId" | "kitchenTicketId" | "status">;

/** Chỉ đổi cách theo dõi ở quầy, không tự báo món đã xong hay đã giao.
 * Phiếu của combo nằm ở các dòng con, phần tách bàn vẫn dùng cùng phiếu gốc. */
export async function manualServiceIds(db: Tx, branchId: string, rows: Line[]) {
  const confirmed = rows.filter((i) => ["SENT", "PREPARING", "READY", "SERVED"].includes(i.status));
  if (!confirmed.length) return new Set<string>();
  if (!(await getSetting(branchId, "kitchen.screenEnabled", db))) {
    return new Set(confirmed.map((i) => i.id));
  }
  const ids = [...new Set(rows.flatMap((i) => i.kitchenTicketId ?? []))];
  if (!ids.length) return new Set<string>();
  const paper = await db.kitchenTicket.findMany({
    where: { branchId, id: { in: ids }, lines: { path: "$.screenEnabled", equals: false } },
    select: { id: true },
  });
  const paperIds = new Set(paper.map((t) => t.id));
  const manual = new Set<string>();
  for (const row of rows) {
    if (row.kitchenTicketId && paperIds.has(row.kitchenTicketId)) {
      manual.add(row.id);
      if (row.parentId) manual.add(row.parentId);
    }
  }
  return manual;
}
