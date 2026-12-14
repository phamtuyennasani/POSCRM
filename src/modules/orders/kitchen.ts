import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { localParts } from "@/lib/business-day";
import type { AuditActor } from "@/modules/audit/audit";
import { kickWorker } from "@/modules/queue/queue";
import { queuePrint } from "@/modules/printing/print-service";
import type { PrintBlock, PrintDoc } from "@/modules/printing/document";
import { publish } from "@/modules/realtime/bus";

// Phiếu bếp (1A.6): mỗi lần gửi, mỗi khu chế biến có món một phiếu (T1A.6).
// Nội dung phiếu chụp lại vào kitchen_tickets.lines để in lại đúng như lần đầu.
// Lệnh in được ghi vào hàng đợi trong cùng giao dịch: gửi bếp thành công thì chắc chắn có lệnh in,
// mã chống trùng "kt:<id phiếu>" để không in lặp (1A.6.3).

export type TicketKind = "ORDER" | "CANCEL" | "REMIND" | "NOTICE";

export interface TicketLine {
  name: string;
  quantity: number;
  unit: string;
  modifiers: string[];
  note: string | null;
  priority: boolean;
  takeaway: boolean;
  combo: string | null; // thuộc combo nào
}

export interface TicketContent {
  orderCode: string;
  orderType: string;
  tables: string;
  queueNumber: number | null;
  guestCount: number;
  staff: string | null;
  station: string;
  at: string; // ISO
  reason: string | null;
  items: TicketLine[];
}

const KIND_TITLE: Record<TicketKind, string> = {
  ORDER: "PHIẾU CHẾ BIẾN",
  CANCEL: "HỦY MÓN",
  REMIND: "NHẮC MÓN",
  NOTICE: "THÔNG BÁO",
};

function qtyText(q: number) {
  return Number.isInteger(q) ? String(q) : q.toLocaleString("vi-VN", { maximumFractionDigits: 3 });
}

export function kitchenTicketDoc(
  kind: TicketKind,
  c: TicketContent,
  opts: { reprint?: boolean } = {},
): PrintDoc {
  const at = localParts(new Date(c.at));
  const time = `${String(at.hour).padStart(2, "0")}:${String(at.minute).padStart(2, "0")} ${String(at.day).padStart(2, "0")}/${String(at.month).padStart(2, "0")}`;
  const where = c.tables || (c.queueNumber ? `Mang về · Số ${c.queueNumber}` : "Mang về");
  const blocks: PrintBlock[] = [
    {
      type: "text",
      text: KIND_TITLE[kind],
      align: "center",
      size: 26,
      bold: true,
      invert: kind !== "ORDER",
    },
    { type: "text", text: c.station, align: "center", size: 20 },
    { type: "text", text: where, align: "center", size: 40, bold: true },
    { type: "row", left: `${c.orderCode} · ${c.guestCount} khách`, right: time, size: 20 },
  ];
  if (c.staff)
    blocks.push({
      type: "text",
      text: `${kind === "CANCEL" ? "Người hủy" : kind === "REMIND" ? "Người nhắc" : "Người gọi"}: ${c.staff}`,
      size: 20,
    });
  if (opts.reprint)
    blocks.push({ type: "text", text: "(IN LẠI)", align: "center", size: 22, bold: true });
  blocks.push({ type: "divider" });
  for (const it of c.items) {
    const flags = [it.priority ? "ƯU TIÊN" : "", it.takeaway ? "MANG VỀ" : ""]
      .filter(Boolean)
      .join(" · ");
    if (flags) blocks.push({ type: "text", text: flags, size: 20, bold: true, invert: true });
    blocks.push({
      type: "cols",
      size: 30,
      bold: true,
      cols: [
        { text: qtyText(it.quantity), width: 16 },
        { text: it.name, width: 84 },
      ],
    });
    if (it.combo) blocks.push({ type: "text", text: `   thuộc ${it.combo}`, size: 20 });
    for (const m of it.modifiers) blocks.push({ type: "text", text: `   + ${m}`, size: 24 });
    if (it.note) blocks.push({ type: "text", text: `   * ${it.note}`, size: 24, bold: true });
    blocks.push({ type: "space", height: 6 });
  }
  if (c.reason) {
    blocks.push({ type: "divider", style: "dashed" });
    blocks.push({ type: "text", text: `Lý do: ${c.reason}`, size: 22, bold: true });
  }
  return { title: `${KIND_TITLE[kind]} ${c.station} · ${c.orderCode}`, blocks };
}

/**
 * Tạo phiếu cho các dòng món, chia theo khu chế biến; khu chỉ in một món một phiếu thì tách từng món.
 * Dòng không có khu chế biến (ví dụ nước đóng chai) không ra phiếu.
 */
export async function createKitchenTickets(
  tx: Tx,
  actor: AuditActor,
  orderId: string,
  itemIds: string[],
  kind: TicketKind,
  reason?: string | null,
): Promise<string[]> {
  if (itemIds.length === 0) return [];
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { tables: { where: { releasedAt: null }, include: { table: true } } },
  });
  const items = await tx.orderItem.findMany({
    where: { id: { in: itemIds } },
    include: { modifiers: true, parent: { select: { name: true } } },
    orderBy: [{ priority: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const stationIds = [...new Set(items.map((i) => i.stationId).filter((s): s is string => !!s))];
  if (stationIds.length === 0) return [];
  const stations = await tx.station.findMany({
    where: { id: { in: stationIds } },
    include: { printer: true },
  });
  const staff = actor.userId
    ? await tx.user.findUnique({ where: { id: actor.userId }, select: { displayName: true } })
    : null;
  const last = await tx.kitchenTicket.aggregate({ where: { orderId }, _max: { batch: true } });
  const batch = (last._max.batch ?? 0) + 1;
  const now = new Date();
  const ids: string[] = [];

  for (const st of stations.sort((a, b) => a.sortOrder - b.sortOrder)) {
    const mine = items.filter((i) => i.stationId === st.id);
    const groups = st.oneItemPerTicket && kind === "ORDER" ? mine.map((i) => [i]) : [mine];
    for (const group of groups) {
      const content: TicketContent = {
        orderCode: order.code,
        orderType: order.type,
        tables: order.tables.map((t) => t.table.name).join(", "),
        queueNumber: order.queueNumber,
        guestCount: order.guestCount,
        staff: staff?.displayName ?? actor.userName,
        station: st.name,
        at: now.toISOString(),
        reason: reason ?? null,
        items: group.map((i) => ({
          name: i.name,
          quantity: Number(i.quantity),
          unit: i.unit,
          modifiers: i.modifiers.map((m) => (m.quantity > 1 ? `${m.name} x${m.quantity}` : m.name)),
          note: i.note,
          priority: i.priority,
          takeaway: i.takeaway,
          combo: i.parent?.name ?? null,
        })),
      };
      const ticket = await tx.kitchenTicket.create({
        data: {
          branchId: order.branchId,
          orderId,
          stationId: st.id,
          kind,
          batch,
          lines: content as never,
          createdBy: actor.userId,
        },
      });
      if (kind === "ORDER") {
        await tx.orderItem.updateMany({
          where: { id: { in: group.map((i) => i.id) } },
          data: { kitchenTicketId: ticket.id },
        });
      }
      if (st.printerId && st.printer?.active && !st.printer.deletedAt) {
        const job = await queuePrint(
          {
            branchId: order.branchId,
            printerId: st.printerId,
            backupPrinterId: st.backupPrinterId,
            doc: kitchenTicketDoc(kind, content),
            copies: st.copies,
            dedupeKey: `kt:${ticket.id}`,
          },
          tx,
        );
        await tx.kitchenTicket.update({ where: { id: ticket.id }, data: { printJobId: job.id } });
      }
      ids.push(ticket.id);
    }
  }
  return ids;
}

/** Gọi sau khi giao dịch xong: đánh thức hàng đợi in và báo màn hình bếp. */
export async function queueKitchenPrint(branchId: string, ticketIds: string[]) {
  if (ticketIds.length === 0) return;
  kickWorker();
  publish({ type: "kitchen.tickets", branchId, data: { ticketIds } });
}

/** In lại phiếu bếp (1A.5.14, 1A.6.4): nội dung giữ như lần đầu, ghi chữ "IN LẠI". */
export async function reprintKitchenTicket(branchId: string, ticketId: string) {
  const t = await prisma.kitchenTicket.findFirst({ where: { id: ticketId, branchId } });
  if (!t || !t.stationId) throw notFound("Không tìm thấy phiếu bếp");
  const st = await prisma.station.findUnique({ where: { id: t.stationId } });
  if (!st?.printerId) throw notFound("Khu chế biến chưa gắn máy in");
  const job = await queuePrint({
    branchId,
    printerId: st.printerId,
    backupPrinterId: st.backupPrinterId,
    doc: kitchenTicketDoc(t.kind as TicketKind, t.lines as unknown as TicketContent, {
      reprint: true,
    }),
    copies: 1,
  });
  await prisma.kitchenTicket.update({ where: { id: t.id }, data: { printJobId: job.id } });
  kickWorker();
  return { jobId: job.id };
}

/** Lịch sử gửi bếp của đơn (1A.5.14): phiếu, giờ, trạng thái in. */
export async function listKitchenTickets(branchId: string, orderId: string) {
  const tickets = await prisma.kitchenTicket.findMany({
    where: { branchId, orderId },
    orderBy: { createdAt: "asc" },
  });
  const jobIds = tickets.map((t) => t.printJobId).filter((x): x is string => !!x);
  const jobs = jobIds.length
    ? await prisma.outboxJob.findMany({ where: { id: { in: jobIds } } })
    : [];
  const stations = await prisma.station.findMany({ where: { branchId } });
  return tickets.map((t) => {
    const job = jobs.find((j) => j.id === t.printJobId);
    const c = t.lines as unknown as TicketContent;
    return {
      id: t.id,
      kind: t.kind,
      batch: t.batch,
      station: stations.find((s) => s.id === t.stationId)?.name ?? c.station,
      createdAt: t.createdAt.toISOString(),
      items: c.items,
      reason: c.reason,
      staff: c.staff,
      print: job ? { status: job.status, error: job.lastError } : null,
    };
  });
}
