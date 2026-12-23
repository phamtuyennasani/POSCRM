import { automatic, header, reverseEntry } from "@/modules/inventory/ledger";
import "server-only";
import type { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, conflict, notFound, ruleViolation } from "@/lib/errors";
import { businessDay, localParts } from "@/lib/business-day";
import { formatDayKey, formatMoney } from "@/lib/format";
import { Prisma } from "@/generated/prisma/client";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import { mapLimit } from "@/lib/map-limit";
import { sumBy } from "@/modules/reports/merge";
import { getSettings } from "@/modules/settings/settings";
import { formatDocCode, nextSequence } from "@/modules/sequences/sequences";
import { runIdempotent } from "@/modules/system/idempotency";
import { dayRange, userNames } from "@/modules/reports/sales";
import {
  receivableOf,
  receiveSchema,
  reconFilterSchema,
  refundReceivable,
  type ReceiptView,
  type ReconChannel,
  type ReconLines,
  type ReconReport,
  type ReconTotals,
} from "./shared";

// Phải nhận từ app và đối soát (2.7.3, 2.7.4, KE-HOACH 5.4 "Quy tắc đơn từ app giao đồ ăn").
// Mỗi đơn app thu đủ ghi một dòng phải nhận trong cùng giao dịch hoàn tất đơn; phiếu hoàn qua app ghi
// một dòng trừ. Một lần nhận gắn vào đúng các dòng app đã trả nên không đơn nào được tính hai lần.

type Db = Tx | typeof prisma;

/** Báo trang đối soát đang mở tải lại. */
export function notifyAppChanged(branchId: string) {
  publish({ type: "app.changed", branchId });
}

async function dayNow(branchId: string) {
  const s = await getSettings(branchId);
  return businessDay(new Date(), s["day.cutoff"], s["day.timezone"]);
}

// ───────────────────────────── Ghi khoản phải nhận ─────────────────────────────

/** Đơn app vừa thu đủ: ghi số phải nhận từ phần tiền "app đối soát". Trả tại quầy hết thì không ghi. */
export async function recordOrderReceivable(
  tx: Tx,
  order: {
    id: string;
    branchId: string;
    channelId: string | null;
    appOrderCode: string | null;
    commissionBp: number;
    feePerOrder: number;
  },
) {
  if (!order.channelId || !order.appOrderCode) return;
  const paid = await tx.payment.aggregate({
    where: { orderId: order.id, kind: "APP", voidedAt: null },
    _sum: { amount: true },
  });
  const amount = paid._sum.amount ?? 0;
  if (amount <= 0) return;
  await tx.appReceivable.create({
    data: {
      branchId: order.branchId,
      channelId: order.channelId,
      orderId: order.id,
      businessDay: await dayNow(order.branchId),
      ...receivableOf(amount, order),
    },
  });
}

/** Tiền "app đối soát" của đơn chưa hoàn lại: phiếu hoàn qua app không được vượt số này. */
export async function appRefundable(db: Db, orderId: string) {
  const r = await db.appReceivable.aggregate({ where: { orderId }, _sum: { amount: true } });
  return r._sum.amount ?? 0;
}

/** Phiếu hoàn qua app: ghi dòng trừ ở ngày lập phiếu (quyết định 82). */
export async function recordRefundReceivable(
  tx: Tx,
  input: { orderId: string; refundId: string; amount: number; businessDay: string },
) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
  if (!order.channelId || !order.appOrderCode)
    throw ruleViolation("“App đối soát” chỉ dùng cho đơn từ app giao đồ ăn");
  const before = await appRefundable(tx, order.id);
  if (input.amount > before)
    throw ruleViolation(
      `Qua app chỉ còn hoàn được ${formatMoney(before)}đ. Phần khách trả tại quầy thì hoàn bằng hình thức khác.`,
    );
  await tx.appReceivable.create({
    data: {
      branchId: order.branchId,
      channelId: order.channelId,
      orderId: order.id,
      refundId: input.refundId,
      businessDay: input.businessDay,
      ...refundReceivable(before, input.amount, order),
    },
  });
}

// ───────────────────────────── Bảng đối soát ─────────────────────────────

const ZERO: ReconTotals = {
  orders: 0,
  gross: 0,
  refunds: 0,
  amount: 0,
  commission: 0,
  fee: 0,
  net: 0,
  settled: 0,
  remaining: 0,
  openLines: 0,
};

/** Đối soát theo kỳ (ngày bán hàng): mỗi app một dòng. Bỏ trống kỳ là từ đầu tháng tới hôm nay. */
export async function reconReport(
  branchId: string,
  raw: z.input<typeof reconFilterSchema>,
): Promise<ReconReport> {
  const f = reconFilterSchema.parse(raw);
  const today = await dayNow(branchId);
  const a = f.from ?? (f.to ? f.to : `${today.slice(0, 8)}01`);
  const b = f.to ?? today;
  const [from, to] = a <= b ? [a, b] : [b, a];
  const inPeriod = { branchId, businessDay: { gte: from, lte: to } };
  const sums = { amount: true, commission: true, fee: true, net: true } as const;
  const [channels, orders, refunds, open, earlier, counter, receipts] = await Promise.all([
    prisma.salesChannel.findMany({
      where: { branchId, kind: "APP" },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.appReceivable.groupBy({
      by: ["channelId"],
      where: { ...inPeriod, refundId: null },
      _sum: sums,
      _count: { _all: true },
    }),
    prisma.appReceivable.groupBy({
      by: ["channelId"],
      where: { ...inPeriod, refundId: { not: null } },
      _sum: sums,
    }),
    prisma.appReceivable.groupBy({
      by: ["channelId"],
      where: { ...inPeriod, receiptId: null },
      _sum: { net: true },
      _count: { _all: true },
    }),
    prisma.appReceivable.groupBy({
      by: ["channelId"],
      where: { branchId, businessDay: { lt: from }, receiptId: null },
      _sum: { net: true },
      _count: { _all: true },
      _min: { businessDay: true },
    }),
    counterPaid(branchId, from, to),
    prisma.appReceipt.findMany({
      where: {
        branchId,
        OR: [
          { receivedDay: { gte: from, lte: to } },
          { dayFrom: { lte: to }, dayTo: { gte: from } },
        ],
      },
      include: { channel: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: RECEIPT_LIMIT,
    }),
  ]);
  const who = await userNames(receipts.flatMap((r) => [r.createdBy, r.voidedBy]));
  const rows: ReconChannel[] = channels.flatMap((c) => {
    const o = orders.find((x) => x.channelId === c.id);
    const r = refunds.find((x) => x.channelId === c.id);
    const e = earlier.find((x) => x.channelId === c.id);
    const paidAtCounter = counter.get(c.id) ?? 0;
    // App đã ngừng dùng hoặc đã xóa chỉ hiện khi còn số liệu
    if (!o && !r && !e && !paidAtCounter && (!c.active || c.deletedAt)) return [];
    const net = (o?._sum.net ?? 0) + (r?._sum.net ?? 0);
    const waiting = open.find((x) => x.channelId === c.id);
    const remaining = waiting?._sum.net ?? 0;
    return [
      {
        channelId: c.id,
        branchId,
        name: c.name,
        deleted: !!c.deletedAt,
        orders: o?._count._all ?? 0,
        gross: o?._sum.amount ?? 0,
        refunds: Math.abs(r?._sum.amount ?? 0),
        amount: (o?._sum.amount ?? 0) + (r?._sum.amount ?? 0),
        commission: (o?._sum.commission ?? 0) + (r?._sum.commission ?? 0),
        fee: (o?._sum.fee ?? 0) + (r?._sum.fee ?? 0),
        net,
        settled: net - remaining,
        remaining,
        openLines: waiting?._count._all ?? 0,
        counterPaid: paidAtCounter,
        earlier: e
          ? { net: e._sum.net ?? 0, lines: e._count._all, from: e._min.businessDay! }
          : null,
      },
    ];
  });
  const total = { ...ZERO };
  for (const r of rows)
    for (const k of Object.keys(ZERO) as (keyof ReconTotals)[]) total[k] += r[k];
  const old = rows.flatMap((r) => (r.earlier ? [r.earlier] : []));
  return {
    from,
    to,
    today,
    channels: rows,
    total,
    earlier: old.length
      ? {
          net: old.reduce((s, x) => s + x.net, 0),
          lines: old.reduce((s, x) => s + x.lines, 0),
          from: old.map((x) => x.from).sort()[0],
        }
      : null,
    receipts: receipts.map((r) => receiptView(r, who)),
    hasAppChannel: channels.some((c) => !c.deletedAt),
  };
}

/** Số dòng "Các lần nhận tiền" nhiều nhất, một chi nhánh hay gộp nhiều nơi. */
const RECEIPT_LIMIT = 200;

/**
 * Đối soát của nhiều chi nhánh (trang Quản lý xem gộp, quyết định 146): mỗi nơi tính bằng đúng reconReport trên
 * cùng một kỳ rồi cộng số tổng. App vẫn mỗi chi nhánh một dòng, vì app, chiết khấu và tiền nhận là của từng nơi.
 */
export async function reconReportIn(
  branchIds: string[],
  raw: z.input<typeof reconFilterSchema>,
): Promise<ReconReport> {
  const f = reconFilterSchema.parse(raw);
  // Chưa chọn kỳ thì từ đầu tháng tới ngày bán hàng mới nhất trong các chi nhánh đang xem
  const today = (await mapLimit(branchIds, dayNow)).sort().at(-1)!;
  const period = { from: f.from ?? f.to ?? `${today.slice(0, 8)}01`, to: f.to ?? today };
  const parts = await mapLimit(branchIds, (id) => reconReport(id, period));
  const [first] = parts;
  if (parts.length === 1) return first;
  const total = { ...ZERO };
  for (const p of parts)
    for (const k of Object.keys(ZERO) as (keyof ReconTotals)[]) total[k] += p.total[k];
  const old = parts.flatMap((p) => (p.earlier ? [p.earlier] : []));
  return {
    from: first.from,
    to: first.to,
    today,
    channels: parts.flatMap((p) => p.channels),
    total,
    earlier: old.length
      ? {
          net: old.reduce((s, x) => s + x.net, 0),
          lines: old.reduce((s, x) => s + x.lines, 0),
          from: old.map((x) => x.from).sort()[0],
        }
      : null,
    receipts: parts
      .flatMap((p) => p.receipts)
      .sort((x, y) => y.at.localeCompare(x.at))
      .slice(0, RECEIPT_LIMIT),
    hasAppChannel: parts.some((p) => p.hasAppChannel),
  };
}

/** Xem gộp trên màn hình: app trùng tên ở các chi nhánh là một dòng (quyết định 152). Tệp Excel vẫn đủ từng nơi. */
export function sumApps(r: ReconReport): ReconReport {
  const channels = sumBy(
    r.channels.map((c) => ({ ...c, channelId: c.name, branchId: "" })),
    (c) => c.name,
  ).map((sum) => {
    const same = r.channels.filter((c) => c.name === sum.name);
    const old = same.flatMap((c) => (c.earlier ? [c.earlier] : []));
    return {
      ...sum,
      deleted: same.every((c) => c.deleted),
      earlier: old.length
        ? {
            net: old.reduce((s, x) => s + x.net, 0),
            lines: old.reduce((s, x) => s + x.lines, 0),
            from: old.map((x) => x.from).sort()[0],
          }
        : null,
    };
  });
  return { ...r, channels };
}

/** Đơn app thu đủ mà không có phần nào qua app (tài xế trả tại quầy): chỉ đếm để chủ quán biết. */
async function counterPaid(branchId: string, from: string, to: string) {
  const { start, end } = await dayRange(branchId, from, to);
  const rows = await prisma.order.findMany({
    where: {
      branchId,
      status: "COMPLETED",
      completedAt: { gte: start, lt: end },
      appOrderCode: { not: null },
      total: { gt: 0 },
      receivables: { none: {} },
    },
    select: { channelId: true },
  });
  const out = new Map<string, number>();
  for (const r of rows) if (r.channelId) out.set(r.channelId, (out.get(r.channelId) ?? 0) + 1);
  return out;
}

type ReceiptRow = Prisma.AppReceiptGetPayload<{ include: { channel: { select: { name: true } } } }>;

function receiptView(r: ReceiptRow, who: Map<string, string>): ReceiptView {
  return {
    id: r.id,
    branchId: r.branchId,
    code: r.code,
    channelId: r.channelId,
    channel: r.channel.name,
    dayFrom: r.dayFrom,
    dayTo: r.dayTo,
    receivedDay: r.receivedDay,
    lineCount: r.lineCount,
    expected: r.expected,
    received: r.received,
    difference: r.received - r.expected,
    note: r.note,
    by: who.get(r.createdBy) ?? "",
    at: r.createdAt.toISOString(),
    voided: r.voidedAt
      ? {
          by: r.voidedBy ? (who.get(r.voidedBy) ?? "") : "",
          at: r.voidedAt.toISOString(),
          reason: r.voidReason ?? "",
        }
      : null,
  };
}

/** Từng đơn, từng phiếu hoàn của một app trong kỳ, để dò với bảng kê của app. */
export async function reconLines(
  branchId: string,
  channelId: string | null,
  from: string,
  to: string,
): Promise<ReconLines> {
  const channel = channelId
    ? await prisma.salesChannel.findFirst({ where: { id: channelId, branchId, kind: "APP" } })
    : null;
  if (channelId && !channel) throw notFound("Không tìm thấy kênh bán");
  const rows = await prisma.appReceivable.findMany({
    where: {
      branchId,
      ...(channelId ? { channelId } : {}),
      businessDay: { gte: from, lte: to },
    },
    include: {
      channel: { select: { name: true } },
      order: { select: { code: true, appOrderCode: true, commissionBp: true } },
      refund: { select: { code: true } },
      receipt: { select: { id: true, code: true } },
    },
    orderBy: [{ businessDay: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return {
    channelId: channelId ?? "",
    name: channel?.name ?? "",
    from,
    to,
    lines: rows.map((r) => ({
      id: r.id,
      branchId: r.branchId,
      kind: r.refundId ? "REFUND" : "ORDER",
      channel: r.channel.name,
      orderId: r.orderId,
      orderCode: r.order.code,
      appOrderCode: r.order.appOrderCode ?? "",
      refundCode: r.refund?.code ?? null,
      businessDay: r.businessDay,
      at: r.createdAt.toISOString(),
      commissionBp: r.order.commissionBp,
      amount: r.amount,
      commission: r.commission,
      fee: r.fee,
      net: r.net,
      receipt: r.receipt,
    })),
  };
}

// ───────────────────────────── Đánh dấu đã nhận ─────────────────────────────

const periodText = (from: string, to: string) =>
  from === to ? formatDayKey(from) : `${formatDayKey(from)} – ${formatDayKey(to)}`;

/** Ghi một lần app chuyển tiền cho các đơn đã chọn (2.7.4, quyết định 83). */
export async function receivePayout(
  actor: AuditActor,
  raw: z.input<typeof receiveSchema>,
  idempotencyKey?: string | null,
) {
  const input = receiveSchema.parse(raw);
  const s = await getSettings(actor.branchId);
  const p = localParts(new Date(), s["day.timezone"]);
  const calendarToday = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  if (input.receivedDay > calendarToday) throw badRequest("Ngày nhận không được ở tương lai");
  const ids = [...new Set(input.lineIds)];
  const result = await runIdempotent(
    idempotencyKey,
    actor,
    "app_receipt.create",
    input,
    async (tx) => {
      const channel = await tx.salesChannel.findFirst({
        where: { id: input.channelId, branchId: actor.branchId, kind: "APP" },
      });
      if (!channel) throw notFound("Không tìm thấy kênh bán");
      const stale = () =>
        conflict(
          "Có đơn vừa được đánh dấu ở máy khác. Đã tải lại danh sách, kiểm tra rồi làm lại.",
        );
      const code = formatDocCode("DS", await nextSequence(actor.branchId, "DS", "", tx));
      const receipt = await tx.appReceipt.create({
        data: {
          branchId: actor.branchId,
          code,
          channelId: channel.id,
          dayFrom: input.receivedDay,
          dayTo: input.receivedDay,
          receivedDay: input.receivedDay,
          lineCount: ids.length,
          expected: 0,
          received: input.received,
          note: input.note || null,
          createdBy: actor.userId!,
        },
      });
      // Chỉ gắn được dòng chưa nhận: hai máy cùng đánh dấu một đơn thì máy sau bị báo
      const taken = await tx.appReceivable.updateMany({
        where: {
          id: { in: ids },
          branchId: actor.branchId,
          channelId: channel.id,
          receiptId: null,
        },
        data: { receiptId: receipt.id },
      });
      if (taken.count !== ids.length) throw stale();
      const sum = await tx.appReceivable.aggregate({
        where: { receiptId: receipt.id },
        _sum: { net: true },
        _min: { businessDay: true },
        _max: { businessDay: true },
      });
      const expected = sum._sum.net ?? 0;
      if (expected !== input.expected) throw stale();
      if (expected < 0)
        throw ruleViolation(
          "Số phải nhận đang âm vì hoàn tiền nhiều hơn tiền đơn. Chọn thêm đơn để app trừ vào.",
        );
      const difference = input.received - expected;
      if (difference && !input.note)
        throw badRequest("Số app chuyển khác số phải nhận: ghi lý do lệch");
      await tx.appReceipt.update({
        where: { id: receipt.id },
        data: {
          expected,
          dayFrom: sum._min.businessDay!,
          dayTo: sum._max.businessDay!,
        },
      });
      await automatic(
        tx,
        header(actor, input.receivedDay),
        "BANK",
        input.received,
        "APP",
        receipt.id,
        "Đối soát app " + code,
      );
      await writeAudit(tx, actor, {
        action: "app_receipt.create",
        entityType: "app_receipt",
        entityId: receipt.id,
        entityLabel: `${code} · ${channel.name}`,
        after: {
          ky: periodText(sum._min.businessDay!, sum._max.businessDay!),
          so_dong: ids.length,
          phai_nhan: expected,
          app_chuyen: input.received,
          ...(difference ? { lech: difference } : {}),
          ngay_nhan: formatDayKey(input.receivedDay),
        },
        reason: input.note || null,
      });
      return { id: receipt.id, code, expected, received: input.received, difference };
    },
  );
  notifyAppChanged(actor.branchId);
  return result;
}

/** Đánh dấu nhầm: hủy lần nhận, các đơn trở về chưa nhận; phiếu vẫn giữ để tra cứu. */
export async function voidReceipt(actor: AuditActor, id: string, reason: string) {
  const result = await transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM app_receipts WHERE id = ${id} FOR UPDATE`;
    const row = await tx.appReceipt.findFirst({
      where: { id, branchId: actor.branchId },
      include: { channel: { select: { name: true } } },
    });
    if (!row) throw notFound("Không tìm thấy lần nhận tiền");
    if (row.voidedAt) throw ruleViolation(`${row.code} đã hủy trước đó`);
    await reverseEntry(tx, actor, "APP", id);
    await tx.appReceivable.updateMany({ where: { receiptId: id }, data: { receiptId: null } });
    await tx.appReceipt.update({
      where: { id },
      data: { voidedAt: new Date(), voidedBy: actor.userId, voidReason: reason },
    });
    await writeAudit(tx, actor, {
      action: "app_receipt.void",
      entityType: "app_receipt",
      entityId: id,
      entityLabel: `${row.code} · ${row.channel.name}`,
      before: {
        ky: periodText(row.dayFrom, row.dayTo),
        phai_nhan: row.expected,
        app_chuyen: row.received,
      },
      reason,
      sensitive: true,
    });
    return { id, code: row.code };
  });
  notifyAppChanged(actor.branchId);
  return result;
}
