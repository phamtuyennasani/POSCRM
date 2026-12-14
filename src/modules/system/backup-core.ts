// Sao lưu và khôi phục cơ sở dữ liệu (0.11.1). Dùng chung cho lệnh dòng lệnh và việc nền.
// Không phụ thuộc Next.js để chạy được bằng `pnpm backup`, `pnpm restore`.
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { createGunzip, createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";

export function dbParts(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port || "3306",
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  };
}

function stamp(d = new Date()) {
  return d.toISOString().replace(/[:]/g, "-").replace(/\..+$/, "");
}

export interface BackupResult {
  file: string;
  bytes: number;
  seconds: number;
}

/** Xuất toàn bộ cơ sở dữ liệu ra file .sql.gz trong thư mục sao lưu. */
export async function backupDatabase(
  url: string,
  dir: string,
  reason = "thu-cong",
): Promise<BackupResult> {
  const db = dbParts(url);
  await mkdir(dir, { recursive: true });
  const file = path.resolve(
    dir,
    `poscrm_${db.database}_${stamp()}_${reason.replace(/[^a-z0-9-]/gi, "")}.sql.gz`,
  );
  const started = Date.now();
  const child = spawn(
    "mysqldump",
    [
      `--host=${db.host}`,
      `--port=${db.port}`,
      `--user=${db.user}`,
      "--single-transaction", // bản sao nhất quán, không khóa bảng khi đang bán
      "--routines",
      "--triggers",
      "--no-tablespaces",
      "--default-character-set=utf8mb4",
      "--set-gtid-purged=OFF",
      db.database,
    ],
    { env: { ...process.env, MYSQL_PWD: db.password }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d.toString()));
  const exited = new Promise<number>((resolve, reject) => {
    child.on("error", (e) => reject(new Error(`Không chạy được mysqldump: ${e.message}`)));
    child.on("close", (code) => resolve(code ?? 1));
  });
  await pipeline(child.stdout, createGzip(), createWriteStream(file));
  const code = await exited;
  if (code !== 0) {
    await unlink(file).catch(() => {});
    throw new Error(`Sao lưu lỗi (mã ${code}): ${stderr.trim().slice(0, 500)}`);
  }
  const s = await stat(file);
  return { file, bytes: s.size, seconds: Math.round((Date.now() - started) / 100) / 10 };
}

/** Nạp một file sao lưu vào cơ sở dữ liệu đích (ghi đè dữ liệu đang có). */
export async function restoreDatabase(url: string, file: string): Promise<void> {
  const db = dbParts(url);
  const child = spawn(
    "mysql",
    [
      `--host=${db.host}`,
      `--port=${db.port}`,
      `--user=${db.user}`,
      "--default-character-set=utf8mb4",
      db.database,
    ],
    { env: { ...process.env, MYSQL_PWD: db.password }, stdio: ["pipe", "inherit", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d.toString()));
  const exited = new Promise<number>((resolve, reject) => {
    child.on("error", (e) => reject(new Error(`Không chạy được mysql: ${e.message}`)));
    child.on("close", (code) => resolve(code ?? 1));
  });
  const input = createReadStream(file);
  await pipeline(
    input,
    file.endsWith(".gz") ? createGunzip() : new (await import("node:stream")).PassThrough(),
    child.stdin,
  );
  const code = await exited;
  if (code !== 0) throw new Error(`Khôi phục lỗi (mã ${code}): ${stderr.trim().slice(0, 500)}`);
}

/** Giữ lại `keep` bản mới nhất, xóa các bản cũ hơn. */
export async function pruneBackups(dir: string, keep: number): Promise<string[]> {
  const files = (await readdir(dir).catch(() => [] as string[])).filter(
    (f) => f.startsWith("poscrm_") && f.endsWith(".sql.gz"),
  );
  files.sort().reverse();
  const removed: string[] = [];
  for (const f of files.slice(keep)) {
    await unlink(path.join(dir, f)).catch(() => {});
    removed.push(f);
  }
  return removed;
}

export async function listBackups(dir: string) {
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) =>
    f.endsWith(".sql.gz"),
  );
  const out = [];
  for (const f of files) {
    const s = await stat(path.join(dir, f));
    out.push({ name: f, bytes: s.size, createdAt: s.mtime });
  }
  return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}
