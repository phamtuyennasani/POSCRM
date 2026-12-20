import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { notFound, ruleViolation } from "@/lib/errors";
import type { AuditActor } from "@/modules/audit/audit";
import { kickWorker } from "@/modules/queue/queue";
import {
  kitchenPrintVersion,
  kitchenPrintSkipped,
  PRINT_OFF,
} from "@/modules/printing/kitchen-print";
import { queuePrint } from "@/modules/printing/print-service";
import { kitchenTicketDoc, type TicketContent, type TicketKind } from "@/modules/printing/docs";
import { getSetting } from "@/modules/settings/settings";
import { getTemplateOptions } from "@/modules/printing/template-service";
import { publish } from "@/modules/realtime/bus";
import { appOrderName } from "./label";

// Phiếu bếp (1A.6): mỗi lần gửi, mỗi khu chế biến có món một phiếu (T1A.6).
// Nội dung phiếu chụp lại vào kitchen_tickets.lines để in lại đúng như lần đầu.
// Luôn lưu phiếu cho màn bếp và lịch sử. Khi bật in, tạo lệnh in trong cùng giao dịch
// với mã chống trùng "kt:<id phiếu>" để không in lặp (1A.6.3).
// Nội dung in theo mẫu phiếu bếp, phiếu hủy món ở trang Mẫu in (1A.3.4).

export type { TicketKind, TicketLine, TicketContent } from "@/modules/printing/docs";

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
    include: {
      tables: {
        where: { releasedAt: null },
        orderBy: { joinedAt: "asc" },
        include: { table: true },
      },
    },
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
  const screenEnabled = await getSetting(order.branchId, "kitchen.screenEnabled", tx);
  const printVersion = await kitchenPrintVersion(order.branchId, tx);
  if (kind === "NOTICE" && !screenEnabled && printVersion === null) return [];
  const template =
    printVersion === null
      ? null
      : await getTemplateOptions(order.branchId, kind === "CANCEL" ? "CANCEL" : "KITCHEN", tx);
  // Đếm lần riêng theo loại phiếu: phiếu nhắc, hủy, báo chuyển bàn không làm nhảy số "gửi bếp lần N"
  const last = await tx.kitchenTicket.aggregate({
    where: { orderId, kind },
    _max: { batch: true },
  });
  const batch = (last._max.batch ?? 0) + 1;
  const now = new Date();
  const ids: string[] = [];

  for (const st of stations.sort((a, b) => a.sortOrder - b.sortOrder)) {
    const mine = items.filter((i) => i.stationId === st.id);
    const groups = st.oneItemPerTicket && kind === "ORDER" ? mine.map((i) => [i]) : [mine];
    for (const group of groups) {
      const content: TicketContent = {
        screenEnabled,
        printEnabled: printVersion !== null,
        orderCode: order.code,
        orderType: order.type,
        tables: order.tables.map((t) => t.table.name).join(", "),
        queueNumber: order.queueNumber,
        app: appOrderName(order),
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
      if (
        printVersion !== null &&
        template &&
        st.printerId &&
        st.printer?.active &&
        !st.printer.deletedAt
      ) {
        const job = await queuePrint(
          {
            branchId: order.branchId,
            printerId: st.printerId,
            kitchenPrintVersion: printVersion,
            backupPrinterId: st.backupPrinterId,
            doc: kitchenTicketDoc(kind, content, template),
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
  const printVersion = await kitchenPrintVersion(branchId);
  if (printVersion === null) throw ruleViolation(PRINT_OFF);
  const st = await prisma.station.findFirst({
    where: { id: t.stationId, branchId },
    include: { printer: true },
  });
  if (!st?.printerId) throw notFound("Khu chế biến chưa gắn máy in");
  if (!st.printer?.active || st.printer.deletedAt)
    throw ruleViolation("Máy in của khu đang ngừng dùng");
  const kind = t.kind as TicketKind;
  const template = await getTemplateOptions(branchId, kind === "CANCEL" ? "CANCEL" : "KITCHEN");
  const job = await queuePrint({
    branchId,
    kitchenPrintVersion: printVersion,
    printerId: st.printerId,
    backupPrinterId: st.backupPrinterId,
    doc: kitchenTicketDoc(kind, t.lines as unknown as TicketContent, template, { reprint: true }),
    copies: 1,
  });
  await prisma.kitchenTicket.update({ where: { id: t.id }, data: { printJobId: job.id } });
  kickWorker();
  return { jobId: job.id };
}

/**
 * Lịch sử gửi bếp của đơn (1A.5.14): phiếu, giờ, trạng thái in.
 * Gồm cả phiếu của các đơn đã ghép vào đơn này (1B.1.3), ghi rõ phiếu từ đơn nào.
 */
export async function listKitchenTickets(branchId: string, orderId: string) {
  const codes = new Map<string, string>();
  let frontier = [orderId];
  for (let depth = 0; frontier.length && depth < 10; depth++) {
    const rows = await prisma.order.findMany({
      where: { branchId, OR: [{ id: { in: frontier } }, { mergedIntoId: { in: frontier } }] },
      select: { id: true, code: true },
    });
    frontier = rows.filter((r) => !codes.has(r.id)).map((r) => r.id);
    rows.forEach((r) => codes.set(r.id, r.code));
  }
  const tickets = await prisma.kitchenTicket.findMany({
    where: { branchId, orderId: { in: [...codes.keys()] } },
    orderBy: { createdAt: "asc" },
  });
  const jobIds = tickets.map((t) => t.printJobId).filter((x): x is string => !!x);
  const jobs = jobIds.length
    ? await prisma.outboxJob.findMany({ where: { id: { in: jobIds } } })
    : [];
  const stations = await prisma.station.findMany({
    where: { branchId },
    select: { id: true, name: true, printer: { select: { active: true, deletedAt: true } } },
  });
  return tickets.map((t) => {
    const job = jobs.find((j) => j.id === t.printJobId);
    const c = t.lines as unknown as TicketContent;
    const station = stations.find((s) => s.id === t.stationId);
    const skipped = job && kitchenPrintSkipped(job);
    return {
      id: t.id,
      kind: t.kind,
      screenEnabled: c.screenEnabled !== false,
      printEnabled: c.printEnabled !== false,
      hasPrinter: !!station?.printer?.active && !station.printer.deletedAt,
      batch: t.batch,
      // Nhóm các phiếu của cùng một lần gửi (mọi khu chung một số lần); đơn đã ghép vào nằm nhóm riêng
      group: `${t.orderId}:${t.kind}:${t.batch}`,
      fromOrder: t.orderId === orderId ? null : (codes.get(t.orderId) ?? null),
      tables: c.tables,
      station: station?.name ?? c.station,
      createdAt: t.createdAt.toISOString(),
      items: c.items,
      reason: c.reason,
      staff: c.staff,
      print: job
        ? { status: skipped ? "SKIPPED" : job.status, error: skipped ?? job.lastError }
        : null,
    };
  });
}
