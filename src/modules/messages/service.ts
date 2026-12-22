import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, ruleViolation } from "@/lib/errors";
import { formatDateTime, formatDayKey, formatVnd } from "@/lib/format";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { profiles } from "@/modules/crm/profiles";
import { enqueue } from "@/modules/queue/queue";
import { runIdempotent } from "@/modules/system/idempotency";
import { dayRange } from "@/modules/reports/sales";
import { addDays } from "@/modules/reports/shared";
import { ownerEvent, type messageInput, type names } from "./shared";
type Event = keyof typeof names;
type Vars = Record<string, string | number>;
export const gatewayReady = () =>
  !!(process.env.POS_MESSAGE_URL?.startsWith("https://") && process.env.POS_MESSAGE_TOKEN);
const valid = (channel: string, s: string) =>
  channel === "EMAIL" ? z.email().safeParse(s).success : /^\+?\d{9,15}$/.test(s);
async function stage(
  tx: Tx,
  branchId: string,
  event: Event,
  ref: string,
  channel: string,
  destination: string,
  template: string,
  vars: Vars,
) {
  const dedupeKey = createHash("sha256")
    .update(JSON.stringify([branchId, event, ref, channel, destination]))
    .digest("hex");
  const body = template
    .replace(/\{([^{}]+)\}/g, (_, key) => String(vars[key] ?? ""))
    .slice(0, 2000);
  const row = await tx.messageLog.upsert({
    where: { dedupeKey },
    create: { branchId, event, channel, destination, body, dedupeKey },
    update: {},
  });
  if (!row.sentAt)
    await enqueue(
      {
        branchId,
        type: "message.send",
        dedupeKey: "msg:" + dedupeKey,
        label: "Tin " + channel + " · " + event,
        payload: { id: row.id },
        maxAttempts: 144,
      },
      tx,
    );
}
export async function eventMessage(
  tx: Tx,
  branchId: string,
  event: Event,
  ref: string,
  vars: Vars,
  customerId?: string | null,
) {
  if (!ownerEvent(event) && !customerId) return;
  const templates = await tx.messageTemplate.findMany({
    where: { branchId, event, enabled: true },
  });
  if (!templates.length) return;
  const c = customerId
    ? await tx.customer.findFirst({ where: { id: customerId, branchId, deletedAt: null } })
    : null;
  for (const t of templates) {
    const dest = ownerEvent(event) ? t.destination : t.channel === "EMAIL" ? c?.email : c?.phone;
    if (dest && valid(t.channel, dest))
      await stage(tx, branchId, event, ref, t.channel, dest, t.body, {
        ...vars,
        khách: c?.name ?? "",
      });
  }
}
export async function bookingMessage(
  tx: Tx,
  branchId: string,
  id: string,
  event: "BOOK" | "ARRIVE" | "CANCEL_BOOK",
) {
  const b = await tx.reservation.findFirst({ where: { id, branchId } });
  if (b)
    await eventMessage(
      tx,
      branchId,
      event,
      id,
      { giờ: formatDateTime(b.startAt), "số khách": b.guests },
      b.customerId,
    );
}
export async function messaging(a: AuditActor, d: z.infer<typeof messageInput>, key: string) {
  const { branchId } = a;
  return runIdempotent(key, a, "messages." + d.op, d, async (tx) => {
    let count = 0;
    if (d.op === "template") {
      const { channel, event, body, enabled } = d;
      const destination = ownerEvent(event) ? d.destination || null : null;
      if (ownerEvent(event) && enabled && (!destination || !valid(channel, destination)))
        throw badRequest("Kiểm tra địa chỉ nhận của chủ quán");
      if (!ownerEvent(event) && channel !== "ZALO" && event !== "BULK")
        throw badRequest("Tin sự kiện cho khách dùng kênh Zalo");
      const data = { branchId, channel, event, body, destination, enabled };
      await tx.messageTemplate.upsert({
        where: { branchId_channel_event: { branchId, channel, event } },
        create: data,
        update: data,
      });
    } else {
      if (!gatewayReady()) throw ruleViolation("Chưa kết nối cổng gửi tin");
      const all = await profiles(tx, branchId, d.group ? undefined : d.customers);
      const selected = all.filter((c) =>
        d.group ? c.groupIds.includes(d.group) : d.customers.includes(c.id),
      );
      if (!selected.length || selected.length > 200)
        throw badRequest("Chọn từ 1 đến 200 khách trong một lần gửi");
      const unique = new Set<string>();
      for (const c of selected) {
        const dest = d.channel === "EMAIL" ? c.email : c.phone;
        if (!dest || !valid(d.channel, dest) || unique.has(dest)) continue;
        unique.add(dest);
        await stage(tx, branchId, "BULK", key, d.channel, dest, d.body, { khách: c.name });
        count++;
      }
      if (!count) throw badRequest("Không có người nhận phù hợp");
    }
    await writeAudit(tx, a, {
      action: "messages." + d.op,
      entityType: "message",
      after: { channel: d.channel, count, event: d.op === "template" ? d.event : "BULK" },
      sensitive: true,
    });
    return { count };
  });
}
export async function deliver(id: string) {
  const log = await prisma.messageLog.findUniqueOrThrow({ where: { id } });
  if (log.sentAt) return;
  if (!gatewayReady()) throw ruleViolation("Chưa kết nối cổng gửi tin");
  // Cổng tiếp nhận phải lưu Idempotency-Key cả khi mất kết nối trước khi phản hồi.
  const response = await fetch(process.env.POS_MESSAGE_URL!, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + process.env.POS_MESSAGE_TOKEN,
      "Idempotency-Key": log.dedupeKey,
    },
    body: JSON.stringify({
      channel: log.channel,
      event: log.event,
      to: log.destination,
      body: log.body,
    }),
  });
  if (!response.ok) throw ruleViolation("Cổng gửi tin phản hồi " + response.status);
  await prisma.messageLog.updateMany({ where: { id, sentAt: null }, data: { sentAt: new Date() } });
}
export async function dailyMessages(branchId: string, today: string) {
  const templates = await prisma.messageTemplate.findMany({
    where: { branchId, enabled: true },
    select: { event: true },
  });
  const on = (event: Event) => templates.some((t) => t.event === event);
  if (!templates.length) return;
  const day = addDays(today, -1);
  await transaction(async (tx) => {
    if (on("DAY")) {
      const { start, end } = await dayRange(branchId, day);
      const [orders, refund] = await Promise.all([
        tx.order.aggregate({
          where: { branchId, status: "COMPLETED", completedAt: { gte: start, lt: end } },
          _sum: { total: true },
          _count: true,
        }),
        tx.refund.aggregate({ where: { branchId, businessDay: day }, _sum: { amount: true } }),
      ]);
      await eventMessage(tx, branchId, "DAY", day, {
        ngày: formatDayKey(day),
        đơn: orders._count,
        tiền: formatVnd((orders._sum.total ?? 0) - (refund._sum.amount ?? 0)),
      });
    }
    if (on("LOW") && (await tx.stockPolicy.count({ where: { branchId, enabled: true } }))) {
      const sums = await tx.stockMovement.groupBy({
        by: ["ingredientId"],
        where: { branchId },
        _sum: { qtyMilli: true },
      });
      const ingredients = await tx.ingredient.findMany({
        where: { branchId, minMilli: { gt: 0 } },
      });
      const low = ingredients.filter(
        (x) =>
          Number(sums.find((s) => s.ingredientId === x.id)?._sum.qtyMilli ?? 0) <=
          Number(x.minMilli),
      );
      if (low.length)
        await eventMessage(
          tx,
          branchId,
          "LOW",
          today +
            ":" +
            low
              .map((i) => i.id)
              .sort()
              .join(","),
          { mã: low.map((i) => i.name).join(", ") },
        );
    }
    if (on("BACKUP") || on("INVOICE")) {
      const jobs = await tx.outboxJob.findMany({
        where: {
          branchId,
          status: { in: ["FAILED", "RETRYING"] },
          type: {
            in: ["backup", "backup.copy", "backup.offsite", "einvoice.issue", "einvoice.correct"],
          },
          updatedAt: { gte: new Date(Date.now() - 86400000) },
        },
        take: 100,
      });
      for (const job of jobs)
        await eventMessage(
          tx,
          branchId,
          job.type.startsWith("backup") ? "BACKUP" : "INVOICE",
          job.id,
          { mã: job.label ?? job.id },
        );
    }
  });
}
export async function messageView(branchId: string) {
  const [templates, logs, customers, groups] = await Promise.all([
    prisma.messageTemplate.findMany({ where: { branchId } }),
    prisma.messageLog.findMany({ where: { branchId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.customer.findMany({
      where: { branchId, deletedAt: null },
      select: { id: true, name: true, phone: true, email: true },
      orderBy: { name: "asc" },
    }),
    prisma.customerGroup.findMany({ where: { branchId }, select: { id: true, name: true } }),
  ]);
  const jobs = await prisma.outboxJob.findMany({
    where: { branchId, dedupeKey: { in: logs.map((l) => "msg:" + l.dedupeKey) } },
    select: { dedupeKey: true, status: true, attempts: true },
  });
  return {
    templates,
    logs: logs.map((l) => ({ ...l, job: jobs.find((j) => j.dedupeKey === "msg:" + l.dedupeKey) })),
    customers,
    groups,
    ready: gatewayReady(),
  };
}
