import "server-only";
import { hostname } from "node:os";
import { prisma, type Tx } from "@/lib/db";
import { newId } from "@/lib/id";
import { publish } from "@/modules/realtime/bus";
import type { OutboxJob, Prisma } from "@/generated/prisma/client";

// Hàng đợi công việc gửi ra ngoài (0.6): in, hóa đơn điện tử, sao lưu...
// Có trạng thái, tự thử lại với khoảng chờ tăng dần, mã chống trùng, không mất việc khi tắt máy.

export type JobHandler = (job: OutboxJob) => Promise<unknown>;

/** Lỗi do dữ liệu (không phải do mạng): không thử lại, chờ người xử lý. */
export class PermanentJobError extends Error {
  /** Đánh dấu bằng thuộc tính: ở chế độ phát triển, Next có thể nạp module này nhiều bản
   *  (trang, API, worker), khi đó `instanceof` giữa các bản không còn đúng. */
  readonly permanent = true;
}

function isPermanent(e: unknown): boolean {
  return (
    e instanceof PermanentJobError ||
    (typeof e === "object" && e !== null && (e as { permanent?: unknown }).permanent === true)
  );
}

/** Bộ xử lý trả về đối tượng này khi việc do nơi khác làm tiếp (phiếu in chờ trạm in lấy, 8B.3). */
export class Handoff {
  readonly handoff = true;
  constructor(readonly data: Prisma.OutboxJobUpdateManyMutationInput) {}
}
function isHandoff(r: unknown): r is Handoff {
  return typeof r === "object" && r !== null && (r as { handoff?: unknown }).handoff === true;
}

const g = globalThis as unknown as { __poscrmJobHandlers?: Map<string, JobHandler> };
const handlers: Map<string, JobHandler> = g.__poscrmJobHandlers ?? new Map();
g.__poscrmJobHandlers = handlers;

export function registerJobHandler(type: string, handler: JobHandler) {
  handlers.set(type, handler);
}

export interface EnqueueInput {
  branchId: string;
  type: string;
  payload: unknown;
  label?: string;
  dedupeKey?: string;
  runAt?: Date;
  maxAttempts?: number;
}

/**
 * Đưa một việc vào hàng đợi. Cùng mã chống trùng thì trả về việc đã có, không tạo việc thứ hai (0.6.3).
 * Truyền `tx` để việc chỉ được tạo khi giao dịch nghiệp vụ thành công.
 */
export async function enqueue(input: EnqueueInput, tx?: Tx): Promise<OutboxJob> {
  const db = tx ?? prisma;
  if (input.dedupeKey) {
    const existing = await db.outboxJob.findUnique({ where: { dedupeKey: input.dedupeKey } });
    if (existing) return existing;
  }
  const job = await db.outboxJob.create({
    data: {
      id: newId(),
      branchId: input.branchId,
      type: input.type,
      label: input.label?.slice(0, 255) ?? null,
      payload: input.payload as never,
      dedupeKey: input.dedupeKey ?? null,
      runAt: input.runAt ?? new Date(),
      maxAttempts: input.maxAttempts ?? 8,
    },
  });
  if (!tx) {
    publish({ type: "queue.changed", branchId: input.branchId, data: { id: job.id } });
    kickWorker();
  }
  return job;
}

/** Khoảng chờ trước lần thử thứ n: 5s, 10s, 20s... tối đa 10 phút. */
export function backoffMs(attempts: number): number {
  return Math.min(5_000 * 2 ** Math.max(0, attempts - 1), 10 * 60_000);
}

const workerId = `${hostname()}:${process.pid}`;

/** Nhận tối đa `limit` việc đến hạn và đánh dấu đang chạy (chỉ một tiến trình nhận được mỗi việc). */
async function claim(limit: number): Promise<OutboxJob[]> {
  const claimId = `${workerId}:${newId()}`;
  // Giờ lấy từ máy chủ ứng dụng (UTC), không dùng NOW() của MySQL để tránh lệch múi giờ.
  const now = new Date();
  await prisma.$executeRaw`UPDATE outbox_jobs
    SET status = 'RUNNING', locked_at = ${now}, locked_by = ${claimId}, updated_at = ${now}
    WHERE status IN ('PENDING', 'RETRYING') AND run_at <= ${now}
    ORDER BY run_at ASC
    LIMIT ${limit}`;
  return prisma.outboxJob.findMany({
    where: { lockedBy: claimId, status: "RUNNING" },
    orderBy: { runAt: "asc" },
  });
}

type Outcome = Prisma.OutboxJobUpdateManyMutationInput;

/** Kết quả của việc đã chạy nhưng chưa ghi được vào cơ sở dữ liệu (đang mất kết nối). */
const unsaved = new Map<string, Outcome>();

async function saveOutcome(id: string, data: Outcome) {
  await prisma.outboxJob.updateMany({ where: { id }, data });
  unsaved.delete(id);
}

async function runJob(job: OutboxJob) {
  const handler = handlers.get(job.type);
  const attempts = job.attempts + 1;
  let outcome: Outcome;
  try {
    if (!handler) throw new PermanentJobError(`Chưa có bộ xử lý cho loại việc "${job.type}"`);
    const result = await handler(job);
    outcome = isHandoff(result)
      ? { ...result.data, lockedAt: null, lockedBy: null }
      : {
          status: "DONE",
          attempts,
          lastError: null,
          finishedAt: new Date(),
          lockedAt: null,
          lockedBy: null,
          result: (result ?? undefined) as never,
        };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const giveUp = isPermanent(e) || attempts >= job.maxAttempts;
    outcome = {
      status: giveUp ? "FAILED" : "RETRYING",
      attempts,
      lastError: message.slice(0, 2000),
      runAt: giveUp ? job.runAt : new Date(Date.now() + backoffMs(attempts)),
      lockedAt: null,
      lockedBy: null,
      finishedAt: giveUp ? new Date() : null,
    };
  }
  // Giữ kết quả tới khi ghi được: phiếu đã in ra giấy mà ghi lỗi thì không in lại lần nữa.
  unsaved.set(job.id, outcome);
  await saveOutcome(job.id, outcome);
  publish({ type: "queue.changed", branchId: job.branchId, data: { id: job.id, type: job.type } });
}

/** Chạy một lượt: nhận các việc đến hạn và xử lý. Trả về số việc đã xử lý. */
export async function processOnce(limit = 10): Promise<number> {
  const jobs = await claim(limit);
  for (const job of jobs) await runJob(job);
  return jobs.length;
}

/** Khi máy chủ khởi động lại: việc đang chạy dở được đưa về hàng chờ để chạy lại (0.6.4). */
export async function recoverStaleJobs(olderThanMs = 0): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const r = await prisma.outboxJob.updateMany({
    where: { status: "RUNNING", lockedAt: { lte: cutoff } },
    data: { status: "PENDING", lockedAt: null, lockedBy: null },
  });
  return r.count;
}

/**
 * Cơ sở dữ liệu lỗi giữa lượt chạy thì các việc tiến trình này đã nhận còn nằm ở "đang chạy". Ghi nốt kết
 * quả của việc đã xong, việc chưa chạy thì đưa về hàng chờ. Chỉ gọi khi vòng xử lý không chạy việc nào.
 */
export async function recoverOwnJobs(): Promise<number> {
  for (const [id, outcome] of unsaved) await saveOutcome(id, outcome);
  const r = await prisma.outboxJob.updateMany({
    where: { status: "RUNNING", lockedBy: { startsWith: `${workerId}:` } },
    data: { status: "PENDING", lockedAt: null, lockedBy: null },
  });
  return r.count;
}

/** Bấm "Chạy lại" trên trang theo dõi (0.6.5). */
export async function retryJob(id: string) {
  const job = await prisma.outboxJob.update({
    where: { id },
    data: {
      status: "PENDING",
      runAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      finishedAt: null,
      // Trạm in nhớ phiếu đã in theo lượt; người bấm in lại thì là lượt mới (8B.4).
      round: { increment: 1 },
      releasedAt: new Date(),
    },
  });
  publish({ type: "queue.changed", branchId: job.branchId, data: { id } });
  kickWorker();
  return job;
}

// ── Vòng chạy nền ──
const state = globalThis as unknown as {
  __poscrmWorker?: {
    timer: NodeJS.Timeout | null;
    running: boolean;
    started: boolean;
    /** Việc dở cần xử lý trước khi nhận việc mới: của mọi tiến trình (vừa khởi động) hay của tiến trình này. */
    recover: "all" | "own" | null;
  };
};
const worker = state.__poscrmWorker ?? {
  timer: null,
  running: false,
  started: false,
  recover: null,
};
state.__poscrmWorker = worker;

async function tick() {
  if (worker.running) return;
  worker.running = true;
  try {
    if (worker.recover) {
      const count = await (worker.recover === "all" ? recoverStaleJobs(0) : recoverOwnJobs());
      worker.recover = null;
      if (count > 0) console.log(`[hàng đợi] đưa ${count} việc chạy dở về hàng chờ`);
    }
    while ((await processOnce(10)) > 0) {
      /* xử lý hết các việc đến hạn */
    }
  } catch (e) {
    // Lượt sau dọn việc dở rồi chạy tiếp, không chờ khởi động lại máy chủ.
    worker.recover ??= "own";
    console.error("[hàng đợi] lỗi vòng xử lý", e);
  } finally {
    worker.running = false;
  }
}

export function kickWorker() {
  if (worker.started) setTimeout(() => void tick(), 10);
}

export function startWorker(intervalMs = 2000) {
  if (worker.started) return;
  worker.started = true;
  // Bật vòng chạy trước rồi mới dọn việc dở: máy vừa có điện lại, MySQL lên sau thì lượt sau dọn tiếp.
  worker.recover = "all";
  worker.timer = setInterval(() => void tick(), intervalMs);
  void tick();
}

export function stopWorker() {
  if (worker.timer) clearInterval(worker.timer);
  worker.timer = null;
  worker.started = false;
}
