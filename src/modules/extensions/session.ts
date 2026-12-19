import type { Tx } from "@/lib/db";
import { ruleViolation } from "@/lib/errors";
import { serviceConfig, quoteTime, second, fromSec, type Span, type Timer } from "./time";
export async function startService(
  tx: Tx,
  branchId: string,
  itemId: string,
  raw: unknown,
  qty: number,
  base: number,
  zone: string,
  now: Date,
) {
  const policy = serviceConfig.parse(raw);
  if (policy.kind === "TIMED") {
    if (qty !== 1) throw ruleViolation("Mỗi dòng tính giờ chỉ mở một phiên");
    await tx.timeSession.create({
      data: {
        branchId,
        itemId,
        policy: { ...policy, base, zone },
        spans: [{ start: second(now), end: null }],
      },
    });
  } else {
    if (!Number.isInteger(qty) || qty < 1 || qty > 500)
      throw ruleViolation("Số khách buffet phải là số nguyên từ 1 đến 500");
    await tx.buffetTicket.create({
      data: {
        branchId,
        itemId,
        seats: qty,
        policy,
        expiresAt: new Date(+now + policy.minutes * 60000),
      },
    });
  }
}
export async function saveSpans(
  tx: Tx,
  row: { id: string; itemId: string; policy: unknown },
  spans: Span[],
  now: number,
) {
  if (
    !spans.length ||
    spans.length > 500 ||
    spans.some(
      (s, i) =>
        s.start > now ||
        (s.end !== null && (s.end < s.start || s.end > now)) ||
        (i > 0 && (spans[i - 1].end ?? Infinity) > s.start),
    )
  )
    throw ruleViolation("Khoảng giờ không hợp lệ hoặc chồng lên nhau");
  const running = spans.at(-1)!.end === null;
  const q = quoteTime(row.policy as Timer, spans, now);
  if (q.total > 2_000_000_000) throw ruleViolation("Số tiền vượt giới hạn");
  await tx.timeSession.update({ where: { id: row.id }, data: { spans, running } });
  await tx.timeSessionSegment.deleteMany({ where: { sessionId: row.id } });
  if (q.segments.length)
    await tx.timeSessionSegment.createMany({
      data: q.segments.map(({ start, end, ...r }) => ({
        ...r,
        sessionId: row.id,
        startAt: fromSec(start),
        endAt: fromSec(end),
      })),
    });
  await tx.orderItem.update({ where: { id: row.itemId }, data: { unitPrice: q.total } });
  return q.total;
}
export async function requireStopped(tx: Tx, orderId: string) {
  if (
    await tx.timeSession.count({
      where: { running: true, item: { orderId, status: { not: "CANCELLED" } } },
    })
  )
    throw ruleViolation("Dừng tính giờ trước khi thu tiền hoặc in tạm tính");
}
export async function stopCancelled(tx: Tx, orderId: string, itemId?: string) {
  const rows = await tx.timeSession.findMany({
    where: { item: { orderId }, itemId, running: true },
  });
  for (const r of rows) {
    const spans = r.spans as unknown as Span[];
    spans.at(-1)!.end = second(new Date());
    await saveSpans(tx, r, spans, second(new Date()));
  }
}

export async function isService(tx: Tx, id: string) {
  return !!(await tx.orderItem.count({
    where: { id, OR: [{ timeSession: { isNot: null } }, { buffetTicket: { isNot: null } }] },
  }));
}
