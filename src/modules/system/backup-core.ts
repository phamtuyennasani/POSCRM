// Sao lưu và khôi phục cơ sở dữ liệu (0.11.1, 1B.7). Dùng chung cho lệnh dòng lệnh và việc nền.
// Không phụ thuộc Next.js để chạy được bằng `pnpm backup`, `pnpm restore`.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { createGunzip, createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";

type MysqlTool = "mysql" | "mysqldump";

function mysqlTool(name: MysqlTool) {
  const dir = process.env.MYSQL_BIN_DIR?.trim();
  return dir ? path.resolve(dir, process.platform === "win32" ? `${name}.exe` : name) : name;
}

/** Theo dõi cả tiến trình và luồng dữ liệu ngay từ đầu, kể cả khi không tìm thấy file chạy. */
async function finishMysql(child: ChildProcess, tool: MysqlTool, stream?: Promise<void>) {
  const exited = new Promise<number>((resolve, reject) => {
    child.once("error", (e) => {
      child.stdin?.destroy();
      child.stdout?.destroy();
      const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
      const message = missing
        ? `Không tìm thấy ${tool} (ENOENT). Đặt MYSQL_BIN_DIR trong .env trỏ đến thư mục bin chứa ${tool} của MySQL, sau đó khởi động lại PosCRM và thử lại.`
        : `Không chạy được ${tool}. Kiểm tra MYSQL_BIN_DIR hoặc PATH. ${e.message}`;
      reject(new Error(message, { cause: e }));
    });
    child.once("close", (code) => resolve(code ?? 1));
  });
  const [exit, io] = await Promise.allSettled([exited, stream]);
  if (exit.status === "rejected") throw exit.reason;
  if (io.status === "rejected" && exit.value === 0) throw io.reason;
  return exit.value;
}

export function dbParts(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname.replace(/^\[|\]$/g, ""),
    port: u.port || "3306",
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  };
}

/** Tên file sao lưu: poscrm_<cơ sở dữ liệu>_<giờ UTC>_<lý do>.sql.gz, xếp theo tên là theo thời gian. */
export function isBackupName(name: string) {
  return name.startsWith("poscrm_") && name.endsWith(".sql.gz");
}

/** Lý do trong tên file: "dem", "ket-ca", "thu-cong", "truoc-khoi-phuc"... */
export function backupReason(name: string): string {
  return /_([a-z-]+)\.sql\.gz$/.exec(name)?.[1] ?? "";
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
    mysqlTool("mysqldump"),
    [
      ...mysqlArgs(db),
      "--single-transaction", // bản sao nhất quán, không khóa bảng khi đang bán
      "--routines",
      "--triggers",
      "--no-tablespaces",
      "--set-gtid-purged=OFF",
      db.database,
    ],
    {
      env: { ...process.env, MYSQL_PWD: db.password },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d.toString()));
  const temp = `${file}.${randomUUID()}.tmp.gz`;
  try {
    const code = await finishMysql(
      child,
      "mysqldump",
      pipeline(child.stdout, createGzip(), createWriteStream(temp, { flags: "wx" })),
    );
    if (code !== 0) throw new Error(`Sao lưu lỗi (mã ${code}): ${stderr.trim().slice(0, 500)}`);
    await verifyBackup(temp);
    await rename(temp, file);
  } catch (e) {
    await unlink(temp).catch(() => {});
    throw e;
  }
  const s = await stat(file);
  return { file, bytes: s.size, seconds: Math.round((Date.now() - started) / 100) / 10 };
}

/**
 * Kiểm tra file sao lưu trọn vẹn: giải nén được hết và có dòng kết thúc mysqldump ghi ở cuối.
 * File bị cắt giữa chừng (đầy ổ, rút ổ khi đang chép) bị từ chối.
 */
export async function verifyBackup(file: string): Promise<void> {
  let tail = "";
  let head = "";
  const sink = new Writable({
    write(chunk: Buffer, _enc, cb) {
      if (head.length < 200) head += chunk.toString("utf8", 0, Math.min(chunk.length, 200));
      tail = (tail + chunk.toString("utf8")).slice(-400);
      cb();
    },
  });
  try {
    await pipeline(
      createReadStream(file),
      file.endsWith(".gz") ? createGunzip() : new PassThrough(),
      sink,
    );
  } catch (e) {
    throw new Error(
      `File sao lưu ${path.basename(file)} bị hỏng: ${e instanceof Error ? e.message : e}`,
    );
  }
  if (!/MySQL dump|MariaDB dump/i.test(head))
    throw new Error(`File ${path.basename(file)} không phải bản sao lưu cơ sở dữ liệu`);
  if (!tail.includes("-- Dump completed"))
    throw new Error(`File sao lưu ${path.basename(file)} không trọn vẹn (thiếu phần cuối)`);
}

/** Thư mục có sẵn và ghi được (ổ cứng ngoài đang cắm). Không tự tạo thư mục. */
export async function checkWritableDir(dir: string): Promise<void> {
  const s = await stat(dir).catch(() => null);
  if (!s?.isDirectory()) throw new Error(`Không thấy thư mục ${dir} (ổ cứng ngoài chưa cắm?)`);
  const probe = path.join(dir, ".poscrm-kiem-tra-ghi");
  try {
    await writeFile(probe, "ok");
    await unlink(probe);
  } catch (e) {
    throw new Error(`Không ghi được vào ${dir}: ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * Chép các bản sao lưu mới nhất (tối đa `keep` bản) còn thiếu sang thư mục ngoài, rồi xóa bản cũ ở đó.
 * Chép ra file tạm rồi đổi tên, nên rút ổ giữa chừng không để lại file dở dang mang tên thật.
 */
export async function syncBackups(localDir: string, externalDir: string, keep: number) {
  await checkWritableDir(externalDir);
  const local = (await readdir(localDir).catch(() => [] as string[])).filter(isBackupName);
  local.sort().reverse();
  const copied: string[] = [];
  for (const name of local.slice(0, keep)) {
    const src = path.join(localDir, name);
    const dest = path.join(externalDir, name);
    const [a, b] = await Promise.all([stat(src), stat(dest).catch(() => null)]);
    if (b && b.size === a.size) continue;
    const tmp = path.join(externalDir, `.${name}.dang-chep`);
    try {
      await copyFile(src, tmp);
      if ((await stat(tmp)).size !== a.size) throw new Error("chép không đủ dung lượng");
      await rename(tmp, dest);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw new Error(
        `Không chép được ${name} ra ${externalDir}: ${e instanceof Error ? e.message : e}`,
      );
    }
    copied.push(name);
  }
  const removed = await pruneBackups(externalDir, keep);
  return { copied, removed };
}

// ── Lệnh mysql cho khôi phục ──

function mysqlArgs(db: ReturnType<typeof dbParts>) {
  // Trên Windows, localhost thường thử IPv6 trước trong khi MySQL của quán chỉ nghe IPv4.
  const host = process.platform === "win32" && db.host === "localhost" ? "127.0.0.1" : db.host;
  return [
    "--protocol=TCP",
    `--host=${host}`,
    `--port=${db.port}`,
    `--user=${db.user}`,
    "--default-character-set=utf8mb4",
  ];
}

/** Chạy một câu SQL bằng lệnh mysql, trả về các dòng kết quả (cột cách nhau bằng tab). */
export async function mysqlQuery(url: string, sql: string, useDatabase = true): Promise<string[]> {
  const db = dbParts(url);
  const child = spawn(
    mysqlTool("mysql"),
    [
      ...mysqlArgs(db),
      "--batch",
      "--skip-column-names",
      "-e",
      sql,
      ...(useDatabase ? [db.database] : []),
    ],
    {
      env: { ...process.env, MYSQL_PWD: db.password },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  child.stderr.on("data", (d) => (err += d.toString()));
  const code = await finishMysql(child, "mysql");
  if (code !== 0) throw new Error(err.trim().slice(0, 500) || `mysql lỗi (mã ${code})`);
  return out.split(/\r?\n/).filter((l) => l.length > 0);
}

function quoteIdent(name: string) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(name))
    throw new Error(`Tên cơ sở dữ liệu không hợp lệ: ${name}`);
  return `\`${name}\``;
}

/** Số bảng đang có trong cơ sở dữ liệu; null nếu cơ sở dữ liệu chưa có. */
export async function tableCount(url: string): Promise<number | null> {
  const name = dbParts(url).database;
  const rows = await mysqlQuery(
    url,
    `SELECT COUNT(t.table_name) FROM information_schema.schemata s LEFT JOIN information_schema.tables t ON t.table_schema = s.schema_name WHERE s.schema_name = '${name.replace(/'/g, "")}' GROUP BY s.schema_name`,
    false,
  );
  return rows.length ? Number(rows[0]) : null;
}

/**
 * Xóa mọi bảng trước khi nạp bản sao lưu. File sao lưu chỉ thay các bảng có trong nó; bảng thêm ở lần nâng
 * cấp sau vẫn còn thì `pnpm db:deploy` báo lỗi "bảng đã có" và phần mềm không cập nhật được nữa.
 */
async function dropAllTables(url: string) {
  const names = await mysqlQuery(
    url,
    "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'",
  );
  if (!names.length) return;
  await mysqlQuery(
    url,
    `SET FOREIGN_KEY_CHECKS = 0; DROP TABLE ${names.map(quoteIdent).join(", ")}`,
  );
}

/** Tóm tắt dữ liệu sau khi khôi phục để người làm đối chiếu. */
export async function dataSummary(url: string) {
  const [row] = await mysqlQuery(
    url,
    "SELECT (SELECT COUNT(*) FROM orders), (SELECT COUNT(*) FROM users), (SELECT COUNT(*) FROM shifts), (SELECT DATE_FORMAT(MAX(created_at), '%Y-%m-%dT%H:%i:%sZ') FROM orders)",
  );
  const [orders, users, shifts, lastOrderAt] = (row ?? "").split("\t");
  return {
    orders: Number(orders ?? 0),
    users: Number(users ?? 0),
    shifts: Number(shifts ?? 0),
    lastOrderAt: lastOrderAt && lastOrderAt !== "NULL" ? lastOrderAt : null,
  };
}

const COUNTED: [label: string, sql: string, money?: true][] = [
  ["Đơn hàng", "SELECT COUNT(*) FROM orders"],
  [
    "Tổng tiền các đơn đã xong",
    "SELECT COALESCE(SUM(total), 0) FROM orders WHERE status = 'COMPLETED'",
    true,
  ],
  ["Dòng món trong đơn", "SELECT COUNT(*) FROM order_items"],
  ["Lượt thu tiền", "SELECT COUNT(*) FROM payments"],
  ["Tổng tiền đã thu", "SELECT COALESCE(SUM(amount), 0) FROM payments", true],
  ["Tổng tiền đã hoàn", "SELECT COALESCE(SUM(amount), 0) FROM refunds", true],
  ["Ca bán hàng", "SELECT COUNT(*) FROM shifts"],
  ["Hóa đơn điện tử", "SELECT COUNT(*) FROM einvoices"],
  ["Món", "SELECT COUNT(*) FROM products"],
  ["Khách hàng", "SELECT COUNT(*) FROM customers"],
  ["Lượt nhập xuất kho", "SELECT COUNT(*) FROM stock_movements"],
  ["Chi nhánh", "SELECT COUNT(*) FROM branches"],
  ["Nhân viên có tài khoản", "SELECT COUNT(*) FROM users"],
];

/**
 * Số liệu để so hai bên khi chuyển máy (8A.9). `code` gộp mọi con số, hai máy cùng mã là khớp hết, khỏi dò
 * từng dòng. Chạy khi phần mềm ở cả hai bên đang dừng.
 */
export async function reconcile(url: string) {
  const [row] = await mysqlQuery(url, `SELECT ${COUNTED.map(([, sql]) => `(${sql})`).join(", ")}`);
  const values = (row ?? "").split("\t");
  const lines = COUNTED.map(([label, , money], i) => ({
    label,
    value: Number(values[i]),
    money: !!money,
  }));
  const code = createHash("sha256").update(values.join("|")).digest("hex").slice(0, 8);
  return { lines, code: `${code.slice(0, 4)} ${code.slice(4)}`.toUpperCase() };
}

export interface RestoreInput {
  /** Chuỗi kết nối cơ sở dữ liệu chính. */
  url: string;
  /** Tên cơ sở dữ liệu đích. */
  target: string;
  file: string;
  /** Thư mục để lưu bản sao lưu dữ liệu đang có trước khi ghi đè cơ sở dữ liệu chính. */
  backupDir: string;
  log?: (line: string) => void;
}

/**
 * Khôi phục theo đúng các bước an toàn (1B.7.2): kiểm tra file trọn vẹn, tạo cơ sở dữ liệu nếu
 * máy mới chưa có, sao lưu dữ liệu đang có trước khi ghi đè cơ sở dữ liệu chính, xóa bảng cũ, nạp file,
 * tóm tắt. Bản sao tạo trước một lần nâng cấp thì chạy `pnpm db:deploy` sau đó để bổ sung bảng mới.
 */
export async function restoreFromBackup(input: RestoreInput) {
  const log = input.log ?? (() => {});
  const targetUrl = new URL(input.url);
  targetUrl.pathname = `/${input.target}`;
  const target = targetUrl.toString();
  log(`Kiểm tra file ${path.basename(input.file)}...`);
  await verifyBackup(input.file);
  let safety: BackupResult | null = null;
  const tables = await tableCount(target);
  if (tables === null) {
    log(`Chưa có cơ sở dữ liệu ${input.target}, tạo mới...`);
    await mysqlQuery(
      target,
      `CREATE DATABASE ${quoteIdent(input.target)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      false,
    );
  } else if (tables > 0) {
    if (input.target === dbParts(input.url).database) {
      log("Sao lưu dữ liệu đang có trước khi ghi đè...");
      safety = await backupDatabase(input.url, input.backupDir, "truoc-khoi-phuc");
      log(`Đã lưu dữ liệu cũ vào ${safety.file}`);
    } else {
      // Gõ nhầm tên cơ sở dữ liệu của phần mềm khác thì dừng, không xóa bảng của họ.
      const [ours] = await mysqlQuery(target, "SHOW TABLES LIKE '\\_prisma\\_migrations'");
      if (!ours)
        throw new Error(
          `Cơ sở dữ liệu ${input.target} đang có bảng nhưng không phải của PosCRM. Chọn tên khác.`,
        );
    }
    log(`Xóa các bảng cũ trong ${input.target}...`);
    await dropAllTables(target);
  }
  log(`Đang nạp vào ${input.target}...`);
  await restoreDatabase(target, input.file);
  const summary = await dataSummary(target);
  return { safety, summary };
}

/** Nạp một file sao lưu vào cơ sở dữ liệu đích (ghi đè dữ liệu đang có). */
export async function restoreDatabase(url: string, file: string): Promise<void> {
  const db = dbParts(url);
  const child = spawn(mysqlTool("mysql"), [...mysqlArgs(db), db.database], {
    env: { ...process.env, MYSQL_PWD: db.password },
    stdio: ["pipe", "inherit", "pipe"],
    windowsHide: true,
  });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d.toString()));
  const code = await finishMysql(
    child,
    "mysql",
    pipeline(
      createReadStream(file),
      file.endsWith(".gz") ? createGunzip() : new PassThrough(),
      child.stdin,
    ),
  );
  if (code !== 0) throw new Error(`Khôi phục lỗi (mã ${code}): ${stderr.trim().slice(0, 500)}`);
}

/** Giữ lại `keep` bản mới nhất, xóa các bản cũ hơn. */
export async function pruneBackups(dir: string, keep: number): Promise<string[]> {
  const files = (await readdir(dir).catch(() => [] as string[])).filter(isBackupName);
  files.sort().reverse();
  const removed: string[] = [];
  for (const f of files.slice(keep)) {
    await unlink(path.join(dir, f)).catch(() => {});
    removed.push(f);
  }
  return removed;
}

export async function listBackups(dir: string) {
  const files = (await readdir(dir).catch(() => [] as string[])).filter(isBackupName);
  const out = [];
  for (const f of files) {
    const s = await stat(path.join(dir, f));
    out.push({ name: f, bytes: s.size, createdAt: s.mtime });
  }
  return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}
