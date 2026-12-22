import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { notFound, ruleViolation } from "@/lib/errors";
import type { OutboxJob } from "@/generated/prisma/client";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { backoffMs, kickWorker } from "@/modules/queue/queue";
import { publish } from "@/modules/realtime/bus";
import { getSetting } from "@/modules/settings/settings";
import { setOnline, type AuthedAgent } from "./agents";
import { printCommands, type PrintPayload } from "./commands";
import { kitchenPrintBlock } from "./kitchen-print";
import { markPrinter } from "./print-service";
import { agentAlive, pickPrinter } from "./reach";

// Giao phiếu cho trạm in (8B.3 đến 8B.6). Một phiếu đi qua: chờ trạm lấy (WAITING) → trạm đang in (SENT)
// → xong (DONE), hoặc lỗi thì quay lại hàng đợi thử lại như máy in thường. Phiếu chờ quá lâu hoặc không
// rõ đã in chưa thì dừng ở HELD để hỏi thu ngân.

/** Trạm giữ chỗ 60 giây; đang in lâu hơn thì mỗi lần hỏi việc được gia hạn. */
const HOLD_MS = 60_000;
/** Két chỉ mở trong lúc thu ngân còn đứng chờ (quyết định 124). */
const DRAWER_MS = 30_000;
/** Phiếu hỏi mà không ai trả lời sau một ngày thì bỏ. */
const FORGET_MS = 24 * 3_600_000;

const DRAWER_LATE = "Két không mở vì trạm in mất kết nối.";
const holder = (agentId: string) => `agent:${agentId}`;

export interface PrintTicket {
  /** Mã phiếu kèm lượt in. Trạm gặp lại mã đã in thì chỉ báo lại kết quả (8B.4). */
  key: string;
  title: string;
  printer: { id: string; name: string; windows: string | null; host: string; port: number };
  /** Lệnh ESC/POS dạng base64 */
  data: string;
}

const ticketKey = (j: Pick<OutboxJob, "id" | "round">) => `${j.id}:${j.round}`;
const waitedSince = (j: Pick<OutboxJob, "createdAt" | "releasedAt">) =>
  (j.releasedAt ?? j.createdAt).getTime();

function changed(job: Pick<OutboxJob, "branchId" | "id">) {
  publish({ type: "queue.changed", branchId: job.branchId, data: { id: job.id, type: "print" } });
}

/** Phiếu đang chờ có còn nên in không. Trả về true khi vẫn in được. */
async function stillWanted(job: OutboxJob, now: number) {
  const payload = job.payload as unknown as PrintPayload;
  const finish = async (data: object) => {
    const r = await prisma.outboxJob.updateMany({ where: { id: job.id, status: "WAITING" }, data });
    if (r.count) changed(job);
    return false;
  };
  const skipped =
    payload.drawerOnly && now - job.createdAt.getTime() > DRAWER_MS
      ? DRAWER_LATE
      : await kitchenPrintBlock(job);
  if (skipped) return finish({ status: "DONE", finishedAt: new Date(now), result: { skipped } });
  const minutes = await getSetting(job.branchId, "print.staleMinutes");
  if (now - waitedSince(job) > minutes * 60_000)
    return finish({ status: "HELD", lastError: `Chờ trạm in quá ${minutes} phút.` });
  return true;
}

/** Lấy phiếu cho trạm: mỗi máy in một phiếu một lúc, đúng thứ tự gửi (8B.3). */
export async function takeTickets(agent: AuthedAgent, now = Date.now()): Promise<PrintTicket[]> {
  const printers = await prisma.printer.findMany({
    where: {
      agentId: agent.id,
      branchId: agent.branchId,
      via: "agent",
      active: true,
      deletedAt: null,
    },
  });
  const out: PrintTicket[] = [];
  for (const printer of printers) {
    if (await prisma.outboxJob.count({ where: { printerId: printer.id, status: "SENT" } }))
      continue;
    const jobs = await prisma.outboxJob.findMany({
      where: { printerId: printer.id, branchId: agent.branchId, status: "WAITING" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 50,
    });
    for (const job of jobs) {
      if (!(await stillWanted(job, now))) continue;
      const mine = await prisma.outboxJob.updateMany({
        where: { id: job.id, status: "WAITING", printerId: printer.id },
        data: { status: "SENT", lockedAt: new Date(now), lockedBy: holder(agent.id) },
      });
      if (!mine.count) continue;
      const payload = job.payload as unknown as PrintPayload;
      try {
        const { bytes } = await printCommands(payload, printer.paperWidth, {
          openDrawer: !!payload.openDrawer && now - job.createdAt.getTime() <= DRAWER_MS,
          maybePrinted: !!job.maybePrintedBy && (job.round > 0 || job.maybePrintedBy !== agent.id),
        });
        out.push({
          key: ticketKey(job),
          title: job.label ?? payload.doc.title,
          printer: {
            id: printer.id,
            name: printer.name,
            windows: printer.windowsName,
            host: printer.host,
            port: printer.port,
          },
          data: Buffer.from(bytes).toString("base64"),
        });
      } catch (e) {
        await prisma.outboxJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            lastError: `Không dựng được phiếu: ${e instanceof Error ? e.message : String(e)}`,
            finishedAt: new Date(now),
            lockedAt: null,
            lockedBy: null,
          },
        });
        changed(job);
        continue;
      }
      break;
    }
  }
  return out;
}

/**
 * Trạm hỏi việc kèm danh sách phiếu nó đang giữ. Phiếu đã giao mà trạm không giữ nghĩa là đường truyền
 * đứt lúc giao: giao lại ngay, không chờ hết 60 giây. Phiếu còn giữ thì gia hạn.
 */
export async function reconcile(agent: AuthedAgent, holding: string[], before: Date) {
  const sent = await prisma.outboxJob.findMany({
    where: { status: "SENT", lockedBy: holder(agent.id), lockedAt: { lt: before } },
    select: { id: true, round: true },
  });
  for (const j of sent) {
    const kept = holding.includes(ticketKey(j));
    await prisma.outboxJob.updateMany({
      where: { id: j.id, status: "SENT", lockedBy: holder(agent.id) },
      data: kept ? { lockedAt: new Date() } : { status: "WAITING", lockedAt: null, lockedBy: null },
    });
  }
}

export const resultsSchema = z.object({
  results: z
    .array(
      z.object({
        key: z.string().regex(/^[0-9A-Z]{26}:\d{1,6}$/),
        ok: z.boolean(),
        /** Trạm tắt giữa lúc in, hoặc Windows không cho biết giấy đã ra chưa. */
        unsure: z.boolean().default(false),
        error: z.string().max(500).default(""),
      }),
    )
    .max(100),
});

export async function reportResults(
  agent: AuthedAgent,
  results: z.infer<typeof resultsSchema>["results"],
) {
  for (const r of results) {
    const [id, round] = r.key.split(":");
    const job = await prisma.outboxJob.findFirst({
      where: { id, branchId: agent.branchId, type: "print", round: Number(round) },
    });
    if (!job) continue;
    const mine = job.status === "SENT" && job.lockedBy === holder(agent.id);
    // Báo muộn: phiếu đã hết hạn giữ chỗ nhưng chưa máy nào khác lấy. Đã in rồi thì chốt luôn.
    const late = ["WAITING", "RETRYING", "HELD"].includes(job.status);
    if (!mine && !(late && r.ok)) continue;
    const free = { lockedAt: null, lockedBy: null };
    const attempts = job.attempts + 1;
    const printer = job.printerId
      ? await prisma.printer.findFirst({ where: { id: job.printerId, branchId: agent.branchId } })
      : null;
    const giveUp = attempts >= job.maxAttempts;
    const data = r.ok
      ? {
          ...free,
          status: "DONE" as const,
          attempts,
          lastError: null,
          finishedAt: new Date(),
          result: {
            printer: printer?.name ?? null,
            agent: agent.name,
            usedBackup: job.printerId !== (job.payload as unknown as PrintPayload).printerId,
          },
        }
      : r.unsure
        ? {
            ...free,
            status: "HELD" as const,
            maybePrintedBy: agent.id,
            lastError: r.error || "Trạm in tắt giữa lúc in, có thể phiếu đã ra giấy.",
          }
        : {
            ...free,
            status: giveUp ? ("FAILED" as const) : ("RETRYING" as const),
            attempts,
            lastError: r.error || "Trạm in báo lỗi",
            runAt: giveUp ? job.runAt : new Date(Date.now() + backoffMs(attempts)),
            finishedAt: giveUp ? new Date() : null,
          };
    const done = await prisma.outboxJob.updateMany({
      where: { id, status: job.status, lockedBy: job.lockedBy },
      data,
    });
    if (!done.count) continue;
    if (printer && (r.ok || !r.unsure))
      await markPrinter(printer.id, r.ok, r.ok ? undefined : r.error);
    changed(job);
  }
}

/** Dọn dẹp mỗi 5 giây: trạm mất kết nối, phiếu giữ quá hạn, phiếu cần sang máy dự phòng. */
export async function sweepDeliveries(now = Date.now()) {
  const agents = await prisma.printAgent.findMany({ where: { online: true } });
  for (const a of agents) if (!agentAlive(a, now)) await setOnline(a, false);

  const late = await prisma.outboxJob.findMany({
    where: { status: "SENT", lockedAt: { lt: new Date(now - HOLD_MS) } },
    select: { id: true, branchId: true, lockedBy: true },
  });
  for (const j of late) {
    const r = await prisma.outboxJob.updateMany({
      where: { id: j.id, status: "SENT", lockedAt: { lt: new Date(now - HOLD_MS) } },
      data: {
        status: "WAITING",
        lockedAt: null,
        lockedBy: null,
        maybePrintedBy: j.lockedBy?.replace(/^agent:/, "") ?? null,
      },
    });
    if (r.count) changed(j);
  }

  const waiting = await prisma.outboxJob.findMany({
    where: { status: "WAITING" },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  let kick = false;
  for (const job of waiting) {
    if (!(await stillWanted(job, now))) continue;
    // Máy khác dùng được, hoặc máy in đã đổi cách nối: trả về hàng đợi để chọn lại.
    const next = await pickPrinter(job.payload as unknown as PrintPayload, job.attempts + 1).catch(
      () => null,
    );
    if (next && next.printer.via === "agent" && next.printer.id === job.printerId) continue;
    const r = await prisma.outboxJob.updateMany({
      where: { id: job.id, status: "WAITING" },
      data: { status: "PENDING", runAt: new Date(now) },
    });
    kick ||= !!r.count;
  }
  if (kick) kickWorker();

  await prisma.outboxJob.updateMany({
    where: { status: "HELD", updatedAt: { lt: new Date(now - FORGET_MS) } },
    data: {
      status: "DONE",
      finishedAt: new Date(now),
      result: { skipped: "Quá một ngày không ai chọn in hay bỏ." },
    },
  });
}

// ── Thu ngân xử lý phiếu kẹt (8B.5, 8B.8) ──

export async function printQueue(branchId: string, now = Date.now()) {
  const [held, stuck] = await Promise.all([
    prisma.outboxJob.findMany({
      where: { branchId, type: "print", status: "HELD" },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
    prisma.outboxJob.count({
      where: {
        branchId,
        type: "print",
        status: { in: ["WAITING", "RETRYING"] },
        createdAt: { lt: new Date(now - 30_000) },
      },
    }),
  ]);
  const printers = held.length
    ? await prisma.printer.findMany({ where: { branchId }, select: { id: true, name: true } })
    : [];
  return {
    stuck,
    held: held.map((j) => ({
      id: j.id,
      label: j.label ?? "Phiếu in",
      printer: printers.find((p) => p.id === j.printerId)?.name ?? null,
      reason: j.lastError,
      maybePrinted: !!j.maybePrintedBy,
      createdAt: j.createdAt.toISOString(),
    })),
  };
}
export type PrintQueue = Awaited<ReturnType<typeof printQueue>>;

export async function decideHeld(actor: AuditActor, id: string, print: boolean) {
  const job = await prisma.outboxJob.findFirst({
    where: { id, branchId: actor.branchId, type: "print" },
  });
  if (!job) throw notFound("Không tìm thấy phiếu");
  const now = new Date();
  const r = await prisma.outboxJob.updateMany({
    where: { id, status: "HELD" },
    data: print
      ? {
          status: "PENDING",
          round: { increment: 1 },
          releasedAt: now,
          runAt: now,
          attempts: 0,
          lastError: null,
        }
      : {
          status: "DONE",
          finishedAt: now,
          result: { skipped: `${actor.userName ?? "Thu ngân"} chọn bỏ, không in.` },
        },
  });
  if (!r.count) throw ruleViolation("Phiếu này đã được xử lý");
  await writeAudit(prisma, actor, {
    action: print ? "print.release" : "print.skip",
    entityType: "outbox_job",
    entityId: id,
    entityLabel: job.label ?? "Phiếu in",
  });
  changed(job);
  if (print) kickWorker();
}
