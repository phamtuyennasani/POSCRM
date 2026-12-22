import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import {
  enqueue,
  processOnce,
  registerJobHandler,
  PermanentJobError,
  recoverOwnJobs,
  recoverStaleJobs,
  backoffMs,
} from "@/modules/queue/queue";
import { ensureSeed } from "./helpers";

let branchId = "";
let calls: Record<string, number> = {};

beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  registerJobHandler("test.flaky", async (job) => {
    const key = job.id;
    calls[key] = (calls[key] ?? 0) + 1;
    throw new Error("Máy in không phản hồi");
  });
  registerJobHandler("test.ok", async (job) => {
    calls[job.dedupeKey ?? job.id] = (calls[job.dedupeKey ?? job.id] ?? 0) + 1;
    return { printed: true };
  });
  registerJobHandler("test.bad", async () => {
    throw new PermanentJobError("Mã số thuế người mua không hợp lệ");
  });
});

beforeEach(async () => {
  calls = {};
  await prisma.outboxJob.deleteMany({ where: { type: { startsWith: "test." } } });
});

async function makeDue(id: string) {
  await prisma.outboxJob.update({ where: { id }, data: { runAt: new Date(Date.now() - 1000) } });
}

// T0.8 Hàng đợi: việc lỗi được thử lại; quá số lần thì dừng ở trạng thái lỗi
describe("T0.8 thử lại khi lỗi", () => {
  it("lỗi tạm thì chuyển sang chờ thử lại với khoảng chờ tăng dần, quá số lần thì báo lỗi", async () => {
    const job = await enqueue({ branchId, type: "test.flaky", payload: {}, maxAttempts: 3 });
    await processOnce();
    let j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("RETRYING");
    expect(j.attempts).toBe(1);
    expect(j.lastError).toContain("Máy in");
    expect(j.runAt.getTime()).toBeGreaterThan(Date.now() + 3000);

    // Chưa đến hạn thì không chạy lại
    expect(await processOnce()).toBe(0);

    await makeDue(job.id);
    await processOnce();
    await makeDue(job.id);
    await processOnce();
    j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("FAILED");
    expect(j.attempts).toBe(3);
    expect(calls[job.id]).toBe(3);
  });

  it("lỗi dữ liệu thì dừng ngay, không thử lại", async () => {
    const job = await enqueue({ branchId, type: "test.bad", payload: {} });
    await processOnce();
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("FAILED");
    expect(j.attempts).toBe(1);
  });

  it("khoảng chờ tăng dần và có giới hạn", () => {
    expect(backoffMs(1)).toBe(5000);
    expect(backoffMs(2)).toBe(10000);
    expect(backoffMs(20)).toBe(600000);
  });
});

// T0.9 Hàng đợi: cùng mã chống trùng chỉ chạy một lần
describe("T0.9 mã chống trùng", () => {
  it("gửi hai lần cùng mã chỉ có một việc và chạy một lần", async () => {
    const a = await enqueue({
      branchId,
      type: "test.ok",
      payload: { n: 1 },
      dedupeKey: "test:print:K-0417",
    });
    const b = await enqueue({
      branchId,
      type: "test.ok",
      payload: { n: 2 },
      dedupeKey: "test:print:K-0417",
    });
    expect(b.id).toBe(a.id);
    await Promise.all([processOnce(), processOnce(), processOnce()]);
    expect(calls["test:print:K-0417"]).toBe(1);
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: a.id } });
    expect(j.status).toBe("DONE");
  });

  it("việc đang chạy dở khi tắt máy được đưa về hàng chờ", async () => {
    const job = await enqueue({ branchId, type: "test.ok", payload: {} });
    await prisma.outboxJob.update({
      where: { id: job.id },
      data: { status: "RUNNING", lockedAt: new Date(), lockedBy: "may-cu" },
    });
    expect(await recoverStaleJobs(0)).toBeGreaterThanOrEqual(1);
    await processOnce();
    expect((await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe(
      "DONE",
    );
  });

  it("cơ sở dữ liệu lỗi giữa lượt: việc đã in không in lại, việc chưa chạy chạy tiếp, không cần khởi động lại", async () => {
    const jobs: { id: string }[] = [];
    for (const n of [1, 2, 3])
      jobs.push(
        await enqueue({ branchId, type: "test.ok", payload: { n }, dedupeKey: `test:mat:${n}` }),
      );
    const other = await enqueue({ branchId, type: "test.ok", payload: {}, dedupeKey: "test:khac" });
    await prisma.outboxJob.update({
      where: { id: other.id },
      data: { status: "RUNNING", lockedAt: new Date(), lockedBy: "may-khac:1:x" },
    });
    // Lần ghi kết quả đầu tiên bị mất kết nối
    const lost = vi
      .spyOn(prisma.outboxJob, "updateMany")
      .mockRejectedValueOnce(new Error("mất kết nối cơ sở dữ liệu"));
    await expect(processOnce()).rejects.toThrow("mất kết nối");
    lost.mockRestore();
    const status = async () =>
      (
        await prisma.outboxJob.findMany({
          where: { id: { in: jobs.map((j) => j.id) } },
          orderBy: { dedupeKey: "asc" },
        })
      ).map((j) => j.status);
    expect(await status()).toEqual(["RUNNING", "RUNNING", "RUNNING"]);

    expect(await recoverOwnJobs()).toBe(2);
    expect((await status()).filter((s) => s === "DONE")).toHaveLength(1);
    await processOnce();
    expect(await status()).toEqual(["DONE", "DONE", "DONE"]);
    for (const n of [1, 2, 3]) expect(calls[`test:mat:${n}`]).toBe(1);
    // Việc máy khác đang chạy không bị giành lại
    expect((await prisma.outboxJob.findUniqueOrThrow({ where: { id: other.id } })).status).toBe(
      "RUNNING",
    );
  });
});
