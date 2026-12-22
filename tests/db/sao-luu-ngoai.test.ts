import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { prisma } from "@/lib/db";
import { processOnce, retryJob } from "@/modules/queue/queue";
import { backupStatus } from "@/modules/system/alerts";
import {
  backupDatabase,
  mysqlQuery,
  reconcile,
  restoreFromBackup,
} from "@/modules/system/backup-core";
import { runBackup } from "@/modules/system/backup-job";
import {
  fetchOffsite,
  listOffsite,
  offsiteConfig,
  openBackup,
  sealBackup,
  syncOffsite,
} from "@/modules/system/backup-offsite";
import { ensureSeed, paidOrderWithEInvoice } from "./helpers";

// 8A.6, T8A.3: bản sao lưu mã hóa gửi ra ngoài VPS, cảnh báo, khôi phục sang máy khác.
const TEST_URL = process.env.TEST_DATABASE_URL!;
const KEY = "khoa-thu-nghiem-".repeat(3);
const config = { remote: "kho:quan-a", key: KEY };
const shadow = process.env.SHADOW_DATABASE_URL
  ? new URL(process.env.SHADOW_DATABASE_URL).pathname.slice(1)
  : null;
let branchId = "";
let root = "";
let local = "";
let outside = "";

const nameAt = (day: number) =>
  `poscrm_thu_2026-12-${String(day).padStart(2, "0")}T02-00-00_dem.sql.gz`;
const dump = (n: number) =>
  gzipSync(`-- MySQL dump 10\nINSERT INTO orders VALUES (${n});\n-- Dump completed\n`);
const offsiteAlert = async (now?: Date) =>
  (await backupStatus(branchId, now)).alerts.find((a) => a.key === "backup.offsite");

async function drain(id: string) {
  for (let i = 0; i < 20; i++) {
    await prisma.outboxJob.update({ where: { id }, data: { runAt: new Date(Date.now() - 1000) } });
    await processOnce(50);
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id } });
    if (j.status === "DONE" || j.status === "FAILED") return j;
  }
  throw new Error("Việc không kết thúc");
}

beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  root = await mkdtemp(path.join(tmpdir(), "poscrm-ngoai-"));
  local = path.join(root, "vps");
  outside = path.join(root, "kho");
  await mkdir(local);
  await mkdir(outside);
  vi.stubEnv("RCLONE_BIN", path.resolve("tests/setup/rclone-gia.mjs"));
  vi.stubEnv("RCLONE_GIA", outside);
  await prisma.outboxJob.updateMany({
    where: { status: { in: ["PENDING", "RETRYING"] } },
    data: { runAt: new Date("2099-01-01T00:00:00Z") },
  });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("8A.6 bản sao lưu ngoài VPS", () => {
  it("chỉ khai báo nơi lưu mà thiếu mã khóa thì báo lỗi, không gửi bản chưa mã hóa", () => {
    expect(offsiteConfig({})).toBeNull();
    expect(() => offsiteConfig({ BACKUP_REMOTE: "kho:a" })).toThrow(/BACKUP_KEY/);
    expect(() => offsiteConfig({ BACKUP_REMOTE: "kho:a", BACKUP_KEY: "ngan" })).toThrow(/32/);
    expect(offsiteConfig({ BACKUP_REMOTE: "kho:a/", BACKUP_KEY: KEY })).toEqual({
      remote: "kho:a",
      key: KEY,
    });
  });

  it("mã hóa rồi mở lại ra đúng nội dung; sai mã khóa hoặc tệp bị sửa thì không ra gì", async () => {
    const src = path.join(root, "goc.sql.gz");
    const big = gzipSync(Buffer.concat([dump(1), Buffer.from("x".repeat(300_000))]));
    await writeFile(src, big);
    const sealed = path.join(root, "goc.enc");
    await sealBackup(src, sealed, KEY);
    const bytes = await readFile(sealed);
    expect(bytes.includes(big.subarray(20, 80))).toBe(false);
    const back = path.join(root, "lai.sql.gz");
    await openBackup(sealed, back, KEY);
    expect((await readFile(back)).equals(big)).toBe(true);

    const wrong = path.join(root, "sai.sql.gz");
    await expect(openBackup(sealed, wrong, KEY + "x")).rejects.toThrow(/BACKUP_KEY/);
    bytes[bytes.length >> 1] ^= 1;
    await writeFile(sealed, bytes);
    await expect(openBackup(sealed, wrong, KEY)).rejects.toThrow(/hỏng/);
    await writeFile(sealed, bytes.subarray(0, 30));
    await expect(openBackup(sealed, wrong, KEY)).rejects.toThrow(/trọn vẹn/);
    expect((await readdir(root)).filter((f) => f.startsWith("sai"))).toEqual([]);
  });

  it("gửi bù bản còn thiếu, giữ đúng số bản ở ngoài, không để lại tệp tạm trên máy chủ", async () => {
    for (let d = 1; d <= 9; d++) await writeFile(path.join(local, nameAt(d)), dump(d));
    const first = await syncOffsite(config, local, 7);
    expect(first.sent).toEqual([5, 6, 7, 8, 9].map(nameAt));
    expect((await syncOffsite(config, local, 7)).sent).toEqual([]);
    for (const d of [10, 11, 12]) await writeFile(path.join(local, nameAt(d)), dump(d));
    const next = await syncOffsite(config, local, 7);
    expect(next).toMatchObject({ removed: 1, count: 7, latest: nameAt(12) });
    expect(await listOffsite(config)).toEqual(
      [12, 11, 10, 9, 8, 7, 6].map((d) => nameAt(d) + ".enc"),
    );
    expect((await readdir(local)).filter((f) => f.startsWith("."))).toEqual([]);
    const got = await fetchOffsite(config, nameAt(12) + ".enc", root);
    expect(gunzipSync(await readFile(got)).toString()).toContain("VALUES (12)");
    await expect(fetchOffsite(config, "../../etc/passwd", root)).rejects.toThrow(/không đúng/);
  });

  it("chạy trên tên miền mà chưa khai báo nơi lưu ngoài thì báo đỏ; trong mạng quán thì không", async () => {
    vi.stubEnv("BACKUP_REMOTE", "");
    expect(await offsiteAlert()).toBeUndefined();
    vi.stubEnv("POS_STAFF_HOST", "quan.example");
    expect(await offsiteAlert()).toMatchObject({ level: "error" });
    vi.stubEnv("POS_STAFF_HOST", "");
  });

  it("sao lưu xong tự gửi ra ngoài; mất mạng thì báo lỗi, bấm Chạy lại là gửi được; quá 30 giờ thì nhắc", async () => {
    vi.stubEnv("BACKUP_REMOTE", "kho:quan-b");
    vi.stubEnv("BACKUP_KEY", KEY);
    expect((await offsiteAlert())?.text).toMatch(/Chưa gửi bản sao lưu nào/);
    const dir = path.join(root, "that");
    await writeFile(path.join(outside, "mat-mang"), "");
    await runBackup(branchId, { reason: "dem", url: TEST_URL, localDir: dir });
    const job = await prisma.outboxJob.findFirstOrThrow({
      where: { branchId, type: "backup.offsite" },
      orderBy: { createdAt: "desc" },
    });
    expect((await drain(job.id)).status).toBe("FAILED");
    expect(await offsiteAlert()).toMatchObject({ level: "error" });
    await rm(path.join(outside, "mat-mang"));
    await retryJob(job.id);
    const done = await drain(job.id);
    expect(done).toMatchObject({ status: "DONE", result: { sent: 1, count: 1 } });
    expect(await offsiteAlert()).toBeUndefined();
    expect((await offsiteAlert(new Date(Date.now() + 31 * 3_600_000)))?.text).toMatch(/30 giờ/);
    expect((await backupStatus(branchId)).offsite).toMatchObject({ on: true, count: 1 });
    expect(JSON.stringify(done)).not.toContain(KEY);
  });

  it.skipIf(!shadow)(
    "T8A.3 mất VPS: lấy bản ở ngoài về máy khác, ra đúng số đơn, số tiền",
    async () => {
      await paidOrderWithEInvoice(branchId, "NGOAI-01");
      const dir = path.join(root, "vps-cu");
      await backupDatabase(TEST_URL, dir, "dem");
      const want = await reconcile(TEST_URL);
      expect(
        want.lines.find((l) => l.label.startsWith("Tổng tiền các đơn"))!.value,
      ).toBeGreaterThan(0);
      const c = { remote: "kho:chuyen-may", key: KEY };
      await syncOffsite(c, dir, 7);
      await rm(dir, { recursive: true });

      const fresh = path.join(root, "vps-moi");
      await mkdir(fresh);
      const file = await fetchOffsite(c, (await listOffsite(c))[0], fresh);
      await restoreFromBackup({ url: TEST_URL, target: shadow!, file, backupDir: fresh });
      const at = new URL(TEST_URL);
      at.pathname = "/" + shadow;
      expect(await reconcile(at.toString())).toEqual(want);
      // Lệch một đồng là mã đối chiếu khác ngay
      await mysqlQuery(
        at.toString(),
        "UPDATE orders SET total = total + 1 WHERE status = 'COMPLETED' LIMIT 1",
      );
      expect((await reconcile(at.toString())).code).not.toBe(want.code);
    },
    300_000,
  );
});
