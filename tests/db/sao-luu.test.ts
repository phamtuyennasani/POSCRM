import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { updateSettings } from "@/modules/settings/settings";
import { processOnce, registerJobHandler, retryJob } from "@/modules/queue/queue";
import { closeShift, computeSummary, BACKUP_AFTER_CLOSE_MS } from "@/modules/shifts/shifts";
import {
  backupDatabase,
  dataSummary,
  dbParts,
  mysqlQuery,
  restoreDatabase,
  restoreFromBackup,
  tableCount,
  verifyBackup,
} from "@/modules/system/backup-core";
import { runBackup } from "@/modules/system/backup-job";
import { backupStatus } from "@/modules/system/alerts";
import { backupOverview, saveBackupSettings } from "@/modules/system/backup-admin";
import { ensureOpenShift, ensureSeed, loginAs } from "./helpers";

// T1B.25, T1B.26: sao lưu, chép ra ổ ngoài, cảnh báo, khôi phục (1B.7.1, 1B.7.2).

const TEST_URL = process.env.TEST_DATABASE_URL!;
let actor: ReturnType<typeof actorOf>;
let branchId: string;
let root: string;
let localDir: string;
let extDir: string;

/** Chạy việc trong hàng đợi đến khi xong hoặc lỗi hẳn (đẩy lần thử kế tiếp lên ngay). */
async function drain(jobId: string) {
  for (let i = 0; i < 20; i++) {
    await prisma.outboxJob.update({
      where: { id: jobId },
      data: { runAt: new Date(Date.now() - 1000) },
    });
    await processOnce(50);
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: jobId } });
    if (j.status === "DONE" || j.status === "FAILED") return j;
  }
  throw new Error("Việc không kết thúc");
}

async function newBackupJob(reason: string, extra: Record<string, unknown> = {}, maxAttempts = 5) {
  return prisma.outboxJob.create({
    data: {
      branchId,
      type: "backup",
      payload: { reason, ...extra },
      runAt: new Date(Date.now() + 3_600_000),
      maxAttempts,
    },
  });
}

beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  const token = await loginAs("minh", "chuquan123");
  actor = actorOf((await findSession(token))!, {
    deviceName: null,
    ip: null,
    userAgent: null,
    token: null,
  });
  root = await mkdtemp(path.join(tmpdir(), "poscrm-sao-luu-"));
  localDir = path.join(root, "may-chu");
  extDir = path.join(root, "o-ngoai");
  await mkdir(extDir);
  // Việc sao lưu trong bài này ghi vào thư mục tạm, không đụng thư mục sao lưu thật.
  await prisma.outboxJob.deleteMany({ where: { type: { in: ["backup", "backup.copy"] } } });
  // Việc còn chờ của các bài trước (in, hóa đơn điện tử) không chạy trong bài này.
  await prisma.outboxJob.updateMany({
    where: { status: { in: ["PENDING", "RETRYING"] } },
    data: { runAt: new Date("2099-01-01T00:00:00Z") },
  });
  registerJobHandler("backup", async (job) => {
    const p = job.payload as { reason: string; url?: string };
    return runBackup(job.branchId, {
      reason: p.reason,
      url: p.url ?? TEST_URL,
      localDir,
      jobId: job.id,
    });
  });
  await updateSettings(actor, {
    "backup.externalDir": "",
    "backup.keep": 7,
    "backup.afterShiftClose": true,
  });
});

afterAll(async () => {
  await prisma.outboxJob.deleteMany({ where: { type: { in: ["backup", "backup.copy"] } } });
  await updateSettings(actor, {
    "backup.externalDir": "",
    "backup.keep": 30,
    "backup.afterShiftClose": true,
  });
  await rm(root, { recursive: true, force: true });
});

describe("T1B.25 sao lưu tự động", () => {
  it("thiếu công cụ MySQL thì báo cấu hình, không thoát tiến trình hay để lại file dở", async () => {
    const dest = path.join(root, "thieu-cong-cu");
    const sql = path.join(root, "rong.sql");
    await writeFile(sql, "");
    vi.stubEnv("MYSQL_BIN_DIR", path.join(root, "khong-co-mysql"));
    try {
      await expect(backupDatabase(TEST_URL, dest)).rejects.toThrow(/mysqldump.*MYSQL_BIN_DIR/);
      expect(await readdir(dest)).toEqual([]);
      await expect(mysqlQuery(TEST_URL, "SELECT 1")).rejects.toThrow(/mysql.*MYSQL_BIN_DIR/);
      await expect(restoreDatabase(TEST_URL, sql)).rejects.toThrow(/mysql.*MYSQL_BIN_DIR/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("chưa có bản nào thì cảnh báo", async () => {
    const s = await backupStatus(branchId);
    expect(s.lastOkAt).toBeNull();
    expect(s.alerts.map((a) => a.key)).toEqual(["backup.none"]);
  });

  it("lưu trên máy chủ, kiểm tra trọn vẹn, giữ đúng số bản; file thiếu phần cuối bị từ chối", async () => {
    await mkdir(localDir, { recursive: true });
    // 8 bản cũ hơn: sau lần sao lưu mới chỉ còn 7 bản (bản mới và 6 bản cũ gần nhất)
    for (let d = 1; d <= 8; d++) {
      await writeFile(
        path.join(localDir, `poscrm_poscrm_test_2026-01-0${d}T03-00-00_dem.sql.gz`),
        gzipSync("-- MySQL dump\n-- Dump completed\n"),
      );
    }
    const job = await drain((await newBackupJob("dem")).id);
    expect(job.status).toBe("DONE");
    const result = job.result as {
      file: string;
      bytes: number;
      removed: number;
      copyJobId: string | null;
    };
    expect(result.file).toMatch(/^poscrm_poscrm_test_.*_dem\.sql\.gz$/);
    expect(result.removed).toBe(2);
    expect(result.copyJobId).toBeNull(); // chưa khai báo ổ ngoài
    const files = (await readdir(localDir)).sort();
    expect(files).toHaveLength(7);
    expect(files.at(-1)).toBe(result.file);
    expect(files[0]).toContain("2026-01-03");
    await verifyBackup(path.join(localDir, result.file));

    const whole = await readFile(path.join(localDir, result.file));
    const cut = path.join(root, "bi-cat.sql.gz");
    await writeFile(cut, whole.subarray(0, Math.floor(whole.length / 2)));
    await expect(verifyBackup(cut)).rejects.toThrow(/bị hỏng|không trọn vẹn/);
    const noEnd = path.join(root, "thieu-cuoi.sql.gz");
    await writeFile(noEnd, gzipSync("-- MySQL dump 10.13\nINSERT INTO x VALUES (1);\n"));
    await expect(verifyBackup(noEnd)).rejects.toThrow(/không trọn vẹn/);

    const s = await backupStatus(branchId);
    expect(s.alerts).toEqual([]);
    expect(s.lastOkFile).toBe(result.file);
  });

  it("chạy lại đúng việc bị thiếu mysqldump sau khi sửa MYSQL_BIN_DIR", async () => {
    const job = await newBackupJob("dem");
    vi.stubEnv("MYSQL_BIN_DIR", path.join(root, "thieu-mysqldump"));
    try {
      const failed = await drain(job.id);
      expect(failed).toMatchObject({ status: "FAILED", attempts: job.maxAttempts });
      expect(failed.lastError).toMatch(/Không tìm thấy mysqldump.*MYSQL_BIN_DIR/);
      expect((await readdir(localDir)).some((name) => name.endsWith(".tmp.gz"))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }

    await retryJob(job.id);
    const done = await drain(job.id);
    expect(done).toMatchObject({
      id: job.id,
      status: "DONE",
      attempts: job.maxAttempts + 1,
      lastError: null,
    });
    const { file } = done.result as { file: string };
    await verifyBackup(path.join(localDir, file));
    expect((await backupStatus(branchId)).alerts).toEqual([]);
  });

  it("chép ra ổ cứng ngoài và giữ đúng số bản ở đó", async () => {
    await saveBackupSettings(actor, { externalDir: extDir, keep: 7, afterShiftClose: true });
    const job = await drain((await newBackupJob("thu-cong")).id);
    const { file, copyJobId } = job.result as { file: string; copyJobId: string };
    expect(copyJobId).toBeTruthy();
    const copy = await drain(copyJobId);
    expect(copy.status).toBe("DONE");
    expect(copy.label).toContain("Chép ra ổ cứng ngoài");
    const ext = (await readdir(extDir)).sort();
    expect(ext).toHaveLength(7);
    expect(ext).toContain(file);
    expect(ext.some((f) => f.startsWith("."))).toBe(false);
    const o = await backupOverview(branchId);
    expect(o.rows[0]).toMatchObject({ id: job.id, state: "copied", reason: "Thủ công", file });
    expect(o.externalCount).toBe(7);
  });

  it("thư mục ổ ngoài phải đang cắm, ghi được và khác thư mục trên máy chủ", async () => {
    await expect(
      saveBackupSettings(actor, {
        externalDir: path.join(root, "khong-co"),
        keep: 7,
        afterShiftClose: true,
      }),
    ).rejects.toThrow(/Không thấy thư mục/);
    await expect(
      saveBackupSettings(actor, { externalDir: "o-ngoai", keep: 7, afterShiftClose: true }),
    ).rejects.toThrow(/đường dẫn đầy đủ/);
    await expect(
      saveBackupSettings(actor, { externalDir: extDir, keep: 5, afterShiftClose: true }),
    ).rejects.toThrow();
  });

  it("ổ ngoài không cắm: bản trên máy chủ vẫn có, báo lỗi; cắm lại bấm Chạy lại thì chép được, hết cảnh báo", async () => {
    await rm(extDir, { recursive: true }); // rút ổ
    let s = await backupStatus(branchId);
    expect(s.alerts.map((a) => a.key)).toEqual(["backup.external"]);

    const job = await drain((await newBackupJob("ket-ca")).id);
    expect(job.status).toBe("DONE");
    const { file, copyJobId } = job.result as { file: string; copyJobId: string };
    expect((await readdir(localDir)).includes(file)).toBe(true);
    const copy = await drain(copyJobId);
    expect(copy.status).toBe("FAILED");
    expect(copy.attempts).toBe(5);
    expect(copy.lastError).toMatch(/Không thấy thư mục/);
    s = await backupStatus(branchId);
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toMatchObject({ key: "backup.copy", level: "error" });
    expect(s.alerts[0]!.text).toContain("Chưa chép được bản sao lưu ra ổ cứng ngoài");
    const o = await backupOverview(branchId);
    expect(o.rows[0]).toMatchObject({
      state: "copy_failed",
      reason: "Kết ca",
      retryJobId: copyJobId,
    });

    await mkdir(extDir); // cắm lại ổ (ổ trống)
    await retryJob(copyJobId);
    expect((await drain(copyJobId)).status).toBe("DONE");
    expect(await readdir(extDir)).toContain(file);
    expect(await readdir(extDir)).toHaveLength(7);
    s = await backupStatus(branchId);
    expect(s.alerts).toEqual([]);
  });

  it("sao lưu lỗi thì báo đỏ; lần sau thành công thì hết; quá 30 giờ không có bản mới thì báo", async () => {
    const bad = new URL(TEST_URL);
    bad.pathname = "/poscrm_test_khong_co";
    const failed = await drain((await newBackupJob("dem", { url: bad.toString() }, 1)).id);
    expect(failed.status).toBe("FAILED");
    let s = await backupStatus(branchId);
    expect(s.alerts[0]).toMatchObject({ key: "backup.failed", level: "error" });
    expect(s.alerts[0]!.text).toMatch(/bị lỗi/);
    expect((await backupOverview(branchId)).rows[0]).toMatchObject({
      state: "failed",
      retryJobId: failed.id,
    });

    const ok = await drain((await newBackupJob("thu-cong")).id);
    expect(ok.status).toBe("DONE");
    await drain((ok.result as { copyJobId: string }).copyJobId);
    s = await backupStatus(branchId);
    expect(s.alerts).toEqual([]);

    s = await backupStatus(branchId, new Date(Date.now() + 31 * 3_600_000));
    expect(s.alerts.map((a) => a.key)).toEqual(["backup.stale"]);
    expect(s.alerts[0]!.text).toContain("hơn 30 giờ");
  });

  it("kết ca thì có việc sao lưu sau 2 phút; tắt tùy chọn thì không", async () => {
    const close = async () => {
      const shiftId = await ensureOpenShift(actor);
      const open = await prisma.shift.findUniqueOrThrow({ where: { id: shiftId } });
      const sum = await computeSummary(prisma, branchId, open);
      await closeShift(actor, shiftId, {
        expectedCash: sum.expectedCash,
        countedCash: sum.expectedCash,
        print: false,
      });
      return prisma.shift.findUniqueOrThrow({ where: { id: shiftId } });
    };
    const shift = await close();
    const job = await prisma.outboxJob.findUniqueOrThrow({
      where: { dedupeKey: `backup:shift:${shift.id}` },
    });
    expect(job.type).toBe("backup");
    expect(job.payload).toMatchObject({ reason: "ket-ca", shiftId: shift.id });
    expect(job.runAt.getTime()).toBe(shift.closedAt!.getTime() + BACKUP_AFTER_CLOSE_MS);
    expect(job.label).toContain(shift.code);

    await updateSettings(actor, { "backup.afterShiftClose": false });
    const shift2 = await close();
    expect(
      await prisma.outboxJob.count({ where: { dedupeKey: `backup:shift:${shift2.id}` } }),
    ).toBe(0);
    await updateSettings(actor, { "backup.afterShiftClose": true });
    await prisma.outboxJob.deleteMany({ where: { id: job.id } });
  });
});

const shadow = process.env.SHADOW_DATABASE_URL
  ? dbParts(process.env.SHADOW_DATABASE_URL).database
  : null;

describe.skipIf(!shadow)("T1B.26 khôi phục", () => {
  // Khôi phục thử vào cơ sở dữ liệu tạm (dùng poscrm_shadow của Prisma, được xóa trắng sau bài).
  const shadowUrl = () => {
    const u = new URL(TEST_URL);
    u.pathname = `/${shadow}`;
    return u.toString();
  };

  afterAll(async () => {
    await mysqlQuery(shadowUrl(), `DROP DATABASE IF EXISTS \`${shadow}\``, false);
    await mysqlQuery(
      shadowUrl(),
      `CREATE DATABASE \`${shadow}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      false,
    );
  });

  // Việc tạo lại toàn bộ bảng và khóa ngoại trên ổ cứng Windows có thể vượt 30 giây.
  const restoreTimeout = 300_000;
  it(
    "sao lưu rồi khôi phục vào cơ sở dữ liệu chưa có: tự tạo, đủ dữ liệu",
    async () => {
      const b = await backupDatabase(TEST_URL, path.join(root, "khoi-phuc"), "thu-cong");
      await mysqlQuery(shadowUrl(), `DROP DATABASE IF EXISTS \`${shadow}\``, false);
      expect(await tableCount(shadowUrl())).toBeNull();
      const lines: string[] = [];
      const r = await restoreFromBackup({
        url: TEST_URL,
        target: shadow!,
        file: b.file,
        backupDir: path.join(root, "khoi-phuc"),
        log: (l) => lines.push(l),
      });
      expect(r.safety).toBeNull(); // không phải cơ sở dữ liệu chính thì không cần sao lưu trước
      expect(lines.some((l) => l.includes("tạo mới"))).toBe(true);
      expect(await tableCount(shadowUrl())).toBe(await tableCount(TEST_URL));
      const want = await dataSummary(TEST_URL);
      expect(want.shifts).toBeGreaterThan(0);
      expect(want.users).toBeGreaterThan(0);
      expect(r.summary).toEqual(want);
      const [u] = await mysqlQuery(
        shadowUrl(),
        "SELECT username FROM users WHERE username = 'minh'",
      );
      expect(u).toBe("minh");
    },
    restoreTimeout,
  );

  it(
    "ghi đè cơ sở dữ liệu chính thì tự sao lưu dữ liệu đang có trước",
    async () => {
      const files = await readdir(path.join(root, "khoi-phuc"));
      const src = path.join(
        root,
        "khoi-phuc",
        files.find((f) => f.endsWith("_thu-cong.sql.gz"))!,
      );
      const r = await restoreFromBackup({
        url: shadowUrl(), // coi poscrm_shadow là cơ sở dữ liệu chính
        target: shadow!,
        file: src,
        backupDir: path.join(root, "truoc"),
      });
      expect(r.safety?.file).toMatch(/_truoc-khoi-phuc\.sql\.gz$/);
      await verifyBackup(r.safety!.file);
    },
    restoreTimeout,
  );

  it(
    "bản sao tạo trước lần nâng cấp: xóa bảng mới hơn để db:deploy chạy lại được; không đụng dữ liệu phần mềm khác",
    async () => {
      const dir = path.join(root, "khoi-phuc");
      const old = path.join(
        dir,
        (await readdir(dir)).find((f) => f.endsWith("_thu-cong.sql.gz"))!,
      );
      const names = () => mysqlQuery(shadowUrl(), "SHOW TABLES");
      const before = await names();
      await mysqlQuery(
        shadowUrl(),
        "CREATE TABLE bang_moi_hon (id INT PRIMARY KEY, branch_id CHAR(26) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci, FOREIGN KEY (branch_id) REFERENCES branches (id))",
      );
      const input = { url: TEST_URL, target: shadow!, file: old, backupDir: dir };
      await restoreFromBackup(input);
      expect(await names()).toEqual(before);

      await mysqlQuery(shadowUrl(), "RENAME TABLE _prisma_migrations TO khong_phai_poscrm");
      try {
        await expect(restoreFromBackup(input)).rejects.toThrow(/không phải của PosCRM/);
        expect(await names()).toHaveLength(before.length);
      } finally {
        await mysqlQuery(shadowUrl(), "RENAME TABLE khong_phai_poscrm TO _prisma_migrations");
      }
    },
    restoreTimeout,
  );

  it("file thiếu phần cuối bị từ chối, dữ liệu đang có không bị đụng", async () => {
    const before = await dataSummary(shadowUrl());
    const whole = await readFile(
      path.join(root, "khoi-phuc", (await readdir(path.join(root, "khoi-phuc")))[0]!),
    );
    const cut = path.join(root, "khoi-phuc-cat.sql.gz");
    await writeFile(cut, whole.subarray(0, Math.floor(whole.length * 0.6)));
    await expect(
      restoreFromBackup({ url: TEST_URL, target: shadow!, file: cut, backupDir: root }),
    ).rejects.toThrow(/bị hỏng|không trọn vẹn/);
    expect(await dataSummary(shadowUrl())).toEqual(before);
  });
});
